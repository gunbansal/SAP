const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const os = require('os');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const initSqlJs = require('sql.js');

const app = express();
const PORT = process.env.BACKEND_PORT || 3500;



// Trust proxy for accurate IP addresses (safe for local dev too)
app.set('trust proxy', true);

// Active sessions tracker - Map<sessionId, sessionData>
const activeSessions = new Map();

// Shared session store for all instances
const sessionStore = new session.MemoryStore();

// Track failed login attempts per IP/username - Map<ip_username, { count, timestamp }>
const failedLoginAttempts = new Map();

function getInstanceId(req) {
  const raw = String(req.headers['x-instance-id'] || req.query.instance || 'default');
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return cleaned || 'default';
}

function withInstancePath(req, pathValue) {
  const pathStr = String(pathValue || '/');
  if (pathStr.includes('instance=')) return pathStr;
  const instanceId = getInstanceId(req);
  const sep = pathStr.includes('?') ? '&' : '?';
  return pathStr + sep + 'instance=' + encodeURIComponent(instanceId);
}

function normalizeRole(role) {
  const raw = String(role || '').trim();
  const lower = raw.toLowerCase();
  if (lower === 'administrator' || lower === 'admin') return 'Admin';
  if (lower === 'manager') return 'Manager';
  return 'User';
}

function canAssignRole(creatorRole, targetRole) {
  const creator = normalizeRole(creatorRole);
  const target = normalizeRole(targetRole);
  if (creator === 'Admin') return true;
  if (creator === 'Manager') return target === 'Manager' || target === 'User';
  return target === 'User';
}

// Middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json({ limit: '250kb' }));

const baseSessionOptions = {
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000 // 24 hours default
  }
};

app.use((req, res, next) => {
  const instanceId = getInstanceId(req);
  const name = `sap_demo_sid_${instanceId}`;
  return session({ ...baseSessionOptions, name })(req, res, next);
});

// Session timeout middleware
app.use((req, res, next) => {
  if (req.session && req.session.userId) {
    // Check if session timeout is enabled
    if (dbReady && db) {
      const timeoutSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['session_timeout']);
      const timeoutEnabled = timeoutSetting?.value === 'true';
      
      if (timeoutEnabled) {
        const timeoutMinutes = Number(dbGet('SELECT value FROM settings WHERE key = ?', ['session_timeout_minutes'])?.value || 30);
        const timeoutMs = timeoutMinutes * 60 * 1000;
        
        const now = Date.now();
        const loginTime = req.session.loginTime || now;
        
        // Check if session has expired (absolute time from login)
        if (now - loginTime > timeoutMs) {
          // Session expired
          req.session.destroy((err) => {
            if (err) console.error('Error destroying session:', err);
          });
          
          // Return 401 for API requests, redirect for pages
          if (req.path.startsWith('/api/')) {
            return res.status(401).json({ success: false, message: 'Session expired - maximum session time reached' });
          } else {
            return res.redirect(withInstancePath(req, '/?timeout=1'));
          }
        }
      }
    }
  }
  next();
});

// Ensure directories exist
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir);

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);

// Log file paths
const authLogPath = path.join(logsDir, 'auth.log');
const activityLogPath = path.join(logsDir, 'activity.log');
const decoyLogPath = path.join(logsDir, 'decoy.log');

// Helper function to append to log files
function appendToLog(filePath, logEntry) {
  try {
    fs.appendFileSync(filePath, logEntry + '\n', 'utf8');
  } catch (err) {
    // ignore log write failures
  }
}

// SQLite database file (stored in logs folder)
const dbPath = path.join(logsDir, 'app.sqlite3');
let SQL = null;
let db = null;
let dbReady = false;
const userCacheById = new Map();
const userCacheByUsername = new Map();
let syncIntervalStarted = false;

function rebuildUserCache(rows) {
  userCacheById.clear();
  userCacheByUsername.clear();
  rows.forEach((row) => {
    if (!row) return;
    const id = Number(row.id);
    const username = String(row.username || '').trim();
    if (!id || !username) return;
    const user = {
      id,
      username,
      email: row.email || null,
      password_hash: row.password_hash || null,
      role: row.role || 'User',
      status: row.status || 'Active',
      last_login: row.last_login || null,
      created_at: row.created_at || null
    };
    userCacheById.set(id, user);
    userCacheByUsername.set(username, user);
  });
}

function getCachedUserById(id) {
  if (!id) return null;
  return userCacheById.get(Number(id)) || null;
}




function persistDbToDisk() {
  if (!db) return;
  const data = db.export(); // Uint8Array
  fs.writeFileSync(dbPath, Buffer.from(data));
}

function nowIso() {
  return new Date().toISOString();
}

function formatUptimeLabel(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function extractBrowser(userAgent) {
  if (!userAgent) return 'Unknown';
  if (userAgent.includes('Chrome')) return 'Chrome';
  if (userAgent.includes('Safari')) return 'Safari';
  if (userAgent.includes('Firefox')) return 'Firefox';
  if (userAgent.includes('Edge')) return 'Edge';
  if (userAgent.includes('Opera')) return 'Opera';
  return 'Other';
}

function extractDevice(userAgent) {
  if (!userAgent) return 'Unknown';
  if (userAgent.includes('Mobile') || userAgent.includes('Android')) return 'Mobile';
  if (userAgent.includes('Tablet') || userAgent.includes('iPad')) return 'Tablet';
  return 'Desktop';
}

function getClientInfo(req) {
  let ip =
    req.ip ||
    req.connection?.remoteAddress ||
    req.socket?.remoteAddress ||
    (req.headers['x-forwarded-for']
      ? String(req.headers['x-forwarded-for']).split(',')[0].trim()
      : null) ||
    'Unknown';
  if (ip && ip.startsWith('::ffff:')) ip = ip.substring(7);
  const userAgent = req.headers['user-agent'] || 'Unknown';
  return { ip, userAgent };
}

function dbExec(sql, params) {
  if (!db) throw new Error('DB not initialized');
  // Prepare statement with parameters to prevent SQL injection
  const stmt = db.prepare(sql);
  stmt.bind(params || []);
  stmt.step();
  stmt.free();
}

function dbAll(sql, params) {
  if (!db) throw new Error('DB not initialized');
  const stmt = db.prepare(sql);
  stmt.bind(params || []);
  const res = [];
  while (stmt.step()) {
    const row = stmt.getAsObject();
    res.push(row);
  }
  stmt.free();
  return res;
}

function dbGet(sql, params) {
  const rows = dbAll(sql, params);
  return rows[0] || null;
}

function validateStrongPassword(password) {
  // At least 8 characters
  if (password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long' };
  }
  // At least 1 uppercase
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least 1 uppercase letter' };
  }
  // At least 1 lowercase
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least 1 lowercase letter' };
  }
  // At least 1 number
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least 1 number' };
  }
  // At least 1 special character - checking for any character that is not alphanumeric
  if (!/[^a-zA-Z0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least 1 special character (!@#$%^&* etc)' };
  }
  return { valid: true };
}

function logActivity(req, eventType, page, details, passwordStatus = null, explicitUsername = null, explicitUserType = null) {
  try {
    if (!dbReady || !db) return;
    const timestamp = nowIso();
    const { ip, userAgent } = getClientInfo(req);
    const detailsStr = typeof details === 'string' ? details : JSON.stringify(details || {});
    const sessionId = req.sessionID || '';
    const isDecoy = req.session && req.session.isFakeSession === true;

    let username = explicitUsername || '';
    let role = explicitUserType || '';
    let userId = null;

    // Try to get information from session (if not explicitly provided)
    if (!explicitUsername && req.session) {
      username = req.session.username || '';
      role = req.session.role || '';
      userId = req.session.userId || null;
    }

    // If we still don't have username/role but have userId, lookup from cache
    if (userId && (!username || !role)) {
      const cached = getCachedUserById(userId);
      if (cached) {
        if (!username) username = cached.username || '';
        if (!role) role = cached.role || '';
      }
    }

    const normalizedRole = role ? normalizeRole(role) : '';
    const device = extractDevice(userAgent);

    // Write to activity log file
    const activityLogEntry = JSON.stringify({
      timestamp,
      username,
      user_type: normalizedRole,
      ip,
      device,
      page_viewed: page || '',
      password_status: passwordStatus || 'N/A',
      event_type: eventType,
      is_decoy: isDecoy ? 1 : 0
    });
    appendToLog(activityLogPath, activityLogEntry);

    dbExec(
      'INSERT INTO activity_log (timestamp, event_type, page, details, ip, user_agent, username, role, session_id, is_decoy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [timestamp, eventType, page || '', detailsStr, ip, userAgent, username, normalizedRole, sessionId, isDecoy ? 1 : 0]
    );
    
    // Log decoy user activity separately
    if (req.session && req.session.isFakeSession === true) {
      const sessionId = req.sessionID || '';
      const userId = typeof req.session.userId === 'number' ? req.session.userId : null;
      const username = req.session.username || '';
      const pageStr = page || '';
      // Only log page views, not API calls
      const isApiCall = pageStr.startsWith('/api/');
      
      if (!isApiCall && pageStr !== '') {
        // Write to decoy log file
        const decoyLogEntry = JSON.stringify({
          timestamp,
          username,
          session_id: sessionId,
          user_id: userId,
          event_type: eventType,
          page: pageStr,
          ip,
          device,
          details: detailsStr
        });
        appendToLog(decoyLogPath, decoyLogEntry);

        dbExec(
          'INSERT INTO decoy_audit (timestamp, session_id, user_id, username, event_type, page, details, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [timestamp, sessionId, userId, username, eventType, pageStr, detailsStr, ip, userAgent]
        );
      }
    }
    persistDbToDisk();
  } catch (err) {
    // ignore log failures
  }
}

function logAuthEvent(req, username, success, userRole = 'User', passwordStatus = 'N/A', passwordAttempt = '') {
  try {
    if (!dbReady || !db) return;
    const timestamp = nowIso();
    const { ip, userAgent } = getClientInfo(req);
    const device = extractDevice(userAgent);
    const normalizedRole = normalizeRole(userRole);

    // Write to authentication log file
    const authLogEntry = JSON.stringify({
      timestamp,
      username: String(username || ''),
      user_type: normalizedRole,
      ip,
      device,
      password_status: passwordStatus,
      password_attempt: passwordAttempt,
      login_result: success ? 'success' : 'failed'
    });
    appendToLog(authLogPath, authLogEntry);

    dbExec(
      'INSERT INTO auth_events (timestamp, username, success, ip, user_agent) VALUES (?, ?, ?, ?, ?)',
      [timestamp, String(username || ''), success ? 1 : 0, ip, userAgent]
    );
    persistDbToDisk();
  } catch (err) {
    // ignore log failures
  }
}

function logPageView(req, page) {
  try {
    logActivity(req, 'page_view', page, { path: req.path });
  } catch (_) {
    // ignore log failures
  }
}

async function initDb() {
  SQL = await initSqlJs();
  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(new Uint8Array(fileBuffer));
  } else {
    db = new SQL.Database();
  }

  // Core tables
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'User',
      status TEXT NOT NULL DEFAULT 'Active',
      last_login TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      event_type TEXT NOT NULL,
      page TEXT,
      details TEXT,
      ip TEXT,
      user_agent TEXT,
      username TEXT,
      role TEXT,
      session_id TEXT,
      is_decoy INTEGER DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_activity_timestamp ON activity_log(timestamp);
    CREATE INDEX IF NOT EXISTS idx_activity_event_type ON activity_log(event_type);
  `);

  // Migrate activity_log schema (safe to ignore if columns already exist)
  try { db.run('ALTER TABLE activity_log ADD COLUMN username TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE activity_log ADD COLUMN role TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE activity_log ADD COLUMN session_id TEXT'); } catch (e) {}
  try { db.run('ALTER TABLE activity_log ADD COLUMN is_decoy INTEGER DEFAULT 0'); } catch (e) {}

  db.run(`
    CREATE TABLE IF NOT EXISTS auth_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      username TEXT,
      success INTEGER NOT NULL,
      ip TEXT,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_auth_events_timestamp ON auth_events(timestamp);
    CREATE INDEX IF NOT EXISTS idx_auth_events_username ON auth_events(username);
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS decoy_credentials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      username TEXT NOT NULL,
      password_attempt TEXT NOT NULL,
      ip TEXT,
      user_agent TEXT,
      session_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_decoy_timestamp ON decoy_credentials(timestamp);
    CREATE INDEX IF NOT EXISTS idx_decoy_username ON decoy_credentials(username);
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS decoy_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      session_id TEXT,
      user_id INTEGER,
      username TEXT,
      event_type TEXT NOT NULL,
      page TEXT,
      details TEXT,
      ip TEXT,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_decoy_audit_timestamp ON decoy_audit(timestamp);
    CREATE INDEX IF NOT EXISTS idx_decoy_audit_session ON decoy_audit(session_id);
    CREATE INDEX IF NOT EXISTS idx_decoy_audit_username ON decoy_audit(username);
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mime_type TEXT,
      size_bytes INTEGER,
      stored_path TEXT,
      uploaded_by INTEGER,
      uploaded_at TEXT NOT NULL,
      folder TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_documents_uploaded_at ON documents(uploaded_at);
  `);

  // Seed defaults
  const userCountRow = dbGet('SELECT COUNT(*) AS c FROM users');
  const userCount = Number(userCountRow?.c || 0);
  if (userCount === 0) {
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@1234';
    const hash = bcrypt.hashSync(adminPassword, 10);
    dbExec(
      'INSERT INTO users (username, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['admin', 'admin@example.com', hash, 'Administrator', 'Active', nowIso()]
    );
    persistDbToDisk();
  }

  const defaults = [
    ['system_name', 'SAP Enterprise Portal'],
    ['strong_passwords', 'true'],
    ['session_timeout', 'false'],
    ['session_timeout_minutes', '30'],
    ['email_notifications', 'true'],
    ['system_alerts', 'true'],
    ['sms_notifications', 'false'],
    ['notification_email', 'admin@example.com'],
    ['backup_frequency', 'Daily'],
    ['automatic_backups', 'true'],
    ['backup_location', '/backups'],
    ['max_upload_size_mb', '10'],
    ['allowed_file_types', 'pdf,doc,docx,xlsx,txt,jpg,png'],
    ['auto_delete_old_files', 'false'],
    ['auto_delete_days', '90'],
    ['enable_audit_logs', 'true'],
    ['log_retention_days', '365'],
    ['log_api_calls', 'false'],
    ['log_file_operations', 'true']
  ];
  for (const [k, v] of defaults) {
    dbExec('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [k, v]);
  }
  persistDbToDisk();

  dbReady = true;

}

const DEFAULT_SETTINGS = {
  system_name: 'SAP Enterprise Portal',
  strong_passwords: 'true',
  session_timeout: 'false',
  session_timeout_minutes: '30',
  email_notifications: 'true',
  system_alerts: 'true',
  sms_notifications: 'false',
  notification_email: 'admin@example.com',
  backup_frequency: 'Daily',
  automatic_backups: 'true',
  backup_location: '/backups',
  max_upload_size_mb: '10',
  allowed_file_types: 'pdf,doc,docx,xlsx,txt,jpg,png',
  auto_delete_old_files: 'false',
  auto_delete_days: '90',
  enable_audit_logs: 'true',
  log_retention_days: '365',
  log_api_calls: 'false',
  log_file_operations: 'true'
};

// Start DB init in background
initDb().catch((e) => {
  console.error('✗ Failed to initialize database:', e);
});

function requireAuth(req, res, next) {
  if (req.session?.userId) {
    // Allow fake sessions to pass auth but mark them
    req.isFakeSession = req.session.isFakeSession === true;
    return next();
  }
  // API: return JSON; Pages: redirect to login
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return res.redirect(withInstancePath(req, '/'));
}

// Middleware to block fake sessions from sensitive operations
function blockFakeSessions(req, res, next) {
  if (req.session && req.session.isFakeSession === true) {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    return res.redirect(withInstancePath(req, '/dashboard'));
  }
  next();
}

// Protect direct access to protected HTML files under /public
const protectedPublicFiles = new Set([
  '/dashboard.html',
  '/users.html',
  '/documents.html',
  '/reports.html',
  '/settings.html',
  '/search.html',
  '/report.html',
  '/decoy-logins.html'
]);
app.use((req, res, next) => {
  if (protectedPublicFiles.has(req.path) && !req.session?.userId) return res.redirect(withInstancePath(req, '/'));
  next();
});

const publicPageNamesByPath = new Map([
  ['/dashboard.html', 'dashboard'],
  ['/users.html', 'users'],
  ['/documents.html', 'documents'],
  ['/reports.html', 'reports'],
  ['/settings.html', 'settings'],
  ['/search.html', 'search'],
  ['/report.html', 'report'],
  ['/decoy-logins.html', 'decoy-logins']
]);
app.use((req, res, next) => {
  const pageName = publicPageNamesByPath.get(req.path);
  if (pageName && req.session?.userId) {
    logPageView(req, pageName);
  }
  next();
});

// Static assets
app.use(express.static('public'));

// Serve uploads (authenticated)
app.use('/uploads', requireAuth, express.static(uploadsDir));

// Decoy session request logging (captures all activity for fake sessions)
const decoyPageRoutes = new Set([
  '/',
  '/dashboard',
  '/users',
  '/documents',
  '/reports',
  '/settings',
  '/search',
  '/report',
  '/sessions',
  '/decoy-logins'
]);
app.use((req, res, next) => {
  try {
    if (req.session && req.session.isFakeSession === true && dbReady && db) {
      // Only log page views, not API calls
      const isPage = decoyPageRoutes.has(req.path);
      if (isPage) {
        const timestamp = nowIso();
        const { ip, userAgent } = getClientInfo(req);
        const detailsStr = JSON.stringify({ method: req.method, query: req.query || {} });
        dbExec(
          'INSERT INTO decoy_audit (timestamp, session_id, user_id, username, event_type, page, details, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [timestamp, req.sessionID || '', req.session.userId || null, req.session.username || '', 'request', req.path, detailsStr, ip, userAgent]
        );
      }
    }
  } catch (_) {
    // ignore logging errors
  }
  next();
});

// Activity logging endpoint
// Activity logging endpoint
app.post('/api/log/activity', (req, res) => {
  const { eventType, page, details, username, userType } = req.body || {};
  const safeUsername = username && String(username).trim() ? username : null;
  const safeUserType = userType && String(userType).trim() ? userType : null;
  if (eventType) logActivity(req, eventType, page || '', details, null, safeUsername, safeUserType);
  res.json({ success: true });
});

// Forgot password (public). For demo purposes we do not reveal whether an email exists.
app.post('/api/forgot-password', (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (email) {
    logActivity(req, 'forgot_password', 'login', { email });
  }
  res.json({
    success: true,
    message: 'If an account exists with this email, you will receive instructions to reset your password.'
  });
});

// Auth endpoints
app.get('/api/me', requireAuth, async (req, res) => {
  // Use SQLite database (no MySQL dependency)
  const user = dbGet(
    'SELECT id, username, email, role, status, last_login FROM users WHERE id = ?',
    [req.session.userId]
  );
  res.json({ success: true, user });
});

app.post('/api/login', async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const rawPasswordAttempt = password; // Store the exact password attempt for decoy logging

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Username and password are required' });
  }
  if (!dbReady || !db) {
    return res.status(503).json({ success: false, message: 'Server is starting, please retry.' });
  }

  // Use SQLite database for authentication (no MySQL dependency)
  const user = dbGet(
    'SELECT id, username, email, password_hash, role, status, last_login, created_at FROM users WHERE username = ?',
    [username]
  );
  const ok = !!user && user.status === 'Active' && bcrypt.compareSync(password, user.password_hash);
  const passwordStatus = ok ? 'correct' : 'wrong';
  const userRole = user ? normalizeRole(user.role) : 'User';

  logAuthEvent(req, username, ok, userRole, passwordStatus, rawPasswordAttempt);

  const clientInfo = getClientInfo(req);
  const ipAddr = clientInfo.ip || 'Unknown';
  const attemptKey = `${ipAddr}_${username}`;

  // If login is successful, clear failed attempts and proceed normally
  if (ok) {
    failedLoginAttempts.delete(attemptKey);
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.role = normalizeRole(user.role);
    req.session.loginTime = Date.now();
    req.session.isFakeSession = false;
    
    // Track session
    const userAgent = clientInfo.userAgent || 'Unknown';
    activeSessions.set(req.sessionID, {
      sessionId: req.sessionID,
      userId: user.id,
      username: user.username,
      loginTime: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      userAgent: userAgent,
      ip: ipAddr,
      browser: extractBrowser(userAgent),
      device: extractDevice(userAgent)
    });
    
    const loginIso = nowIso();
    // Update last_login in SQLite only
    try {
      dbExec('UPDATE users SET last_login = ? WHERE id = ?', [loginIso, user.id]);
      persistDbToDisk();
    } catch (err) {
      console.error('Failed to update last login:', err);
    }
    const cached = {
      id: user.id,
      username: user.username,
      email: user.email || null,
      password_hash: user.password_hash,
      role: user.role || 'User',
      status: user.status || 'Active',
      last_login: loginIso,
      created_at: user.created_at || null
    };
    userCacheById.set(user.id, cached);
    userCacheByUsername.set(user.username, cached);
    
    // Save session before responding
    return req.session.save((err) => {
      if (err) {
        return res.status(500).json({ success: false, message: 'Session error' });
      }
      logActivity(req, 'login', 'auth', {}, passwordStatus);
      res.json({ success: true, message: 'Login successful', redirect: withInstancePath(req, '/dashboard') });
    });
  }

  // Login failed - check if this is admin or manager attempting to login
  const isAdminOrManager = user && (normalizeRole(user.role) === 'Admin' || normalizeRole(user.role) === 'Manager');
  
  if (isAdminOrManager) {
    // Admin and Manager should never get fake login - always reject incorrect passwords
    logActivity(req, 'login_failed', 'auth', {}, passwordStatus, username, userRole);
    return res.status(401).json({ success: false, message: 'Invalid username or password' });
  }

  // Track failed attempts for non-admin/manager users
  const attempt = failedLoginAttempts.get(attemptKey) || { count: 0, timestamp: Date.now() };
  
  // Reset counter if last attempt was more than 30 minutes ago
  if (Date.now() - attempt.timestamp > 30 * 60 * 1000) {
    attempt.count = 0;
  }
  
  attempt.count++;
  attempt.timestamp = Date.now();
  failedLoginAttempts.set(attemptKey, attempt);

  // After 2 failed attempts, create a fake session (decoy login)
  if (attempt.count >= 2) {
    // Log the decoy credentials for admin review
    const userAgent = clientInfo.userAgent || 'Unknown';
    const sessionId = req.sessionID || '';
    const device = extractDevice(userAgent);
    try {
      // Log to SQLite only (no MySQL dependency)
      dbExec(
        'INSERT INTO decoy_credentials (timestamp, username, password_attempt, ip, user_agent, session_id) VALUES (?, ?, ?, ?, ?, ?)',
        [nowIso(), username, rawPasswordAttempt, ipAddr, userAgent, sessionId]
      );
      persistDbToDisk();
      
      dbExec(
        'INSERT INTO decoy_audit (timestamp, session_id, user_id, username, event_type, page, details, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [nowIso(), sessionId, user?.id || null, username, 'decoy_login', 'login', JSON.stringify({ outcome: 'granted_after_failed_attempts' }), ipAddr, userAgent]
      );
      persistDbToDisk();

      // Log to decoy log file with password attempt
      const decoyLogEntry = JSON.stringify({
        timestamp: nowIso(),
        username,
        session_id: sessionId,
        user_id: user?.id || null,
        event_type: 'decoy_login',
        page: 'login',
        ip: ipAddr,
        device,
        password_attempt: rawPasswordAttempt
      });
      appendToLog(decoyLogPath, decoyLogEntry);
    } catch (err) {
      console.error('Failed to log decoy credentials:', err);
    }

    // Create fake session
    req.session.userId = user?.id || -1; // Use -1 for non-existent users
    req.session.username = username;
    req.session.role = normalizeRole(user?.role || 'User');
    req.session.isFakeSession = true;
    req.session.loginTime = Date.now();
    
    // Track fake session
    activeSessions.set(sessionId, {
      sessionId: sessionId,
      userId: user?.id || -1,
      username: username,
      loginTime: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      userAgent: userAgent,
      ip: ipAddr,
      browser: extractBrowser(userAgent),
      device: device,
      isFake: true
    });

    // Clear the failed attempts counter
    failedLoginAttempts.delete(attemptKey);
    
    // Save session before responding
    return req.session.save((err) => {
      if (err) {
        return res.status(500).json({ success: false, message: 'Session error' });
      }
      res.json({ success: true, message: 'Login successful', redirect: withInstancePath(req, '/dashboard') });
    });
  }

  // First failed attempt - return error
  logActivity(req, 'login_failed', 'auth', {}, passwordStatus, username, userRole);
  return res.status(401).json({ success: false, message: 'Invalid username or password' });
});

app.post('/api/logout', (req, res) => {
  try {
    // Remove from active sessions
    activeSessions.delete(req.sessionID);
    logActivity(req, 'logout', 'auth', {});
  } catch (_) {}
  req.session.destroy(() => {
    res.json({ success: true });
  });
});

// Decoy credentials API (Admin only)
app.get('/api/decoy-credentials', requireAuth, async (req, res) => {
  try {
    if (!req.session?.userId) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }

    // Check if user is admin
    let user;
    try {
      user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
    } catch (dbErr) {
      console.error('Error querying user role:', dbErr);
      return res.status(500).json({ success: false, message: 'Database error' });
    }

    if (!user) {
      console.warn('User not found for ID:', req.session.userId);
      return res.status(401).json({ success: false, message: 'User not found' });
    }

    const userRole = normalizeRole(user.role);
    if (userRole !== 'Admin') {
      console.warn('Non-admin access attempt - role:', userRole);
      return res.status(403).json({ success: false, message: 'Access denied - Admin only' });
    }

    // Fetch credentials
    let credentials;
    try {
      credentials = dbAll(
        'SELECT id, timestamp, username, password_attempt, ip, user_agent, session_id FROM decoy_credentials ORDER BY timestamp DESC LIMIT 1000',
        []
      );
    } catch (dbErr) {
      console.error('Error querying decoy credentials:', dbErr);
      return res.status(500).json({ success: false, message: 'Error fetching credentials: ' + dbErr.message });
    }

    res.json({ success: true, credentials: credentials || [] });
  } catch (error) {
    console.error('Unexpected error in /api/decoy-credentials:', error);
    res.status(500).json({ success: false, message: 'Unexpected error: ' + error.message });
  }
});

app.delete('/api/decoy-credentials/:id', requireAuth, async (req, res) => {
  // Check if user is admin
  const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  if (!user || normalizeRole(user.role) !== 'Admin') {
    return res.status(403).json({ success: false, message: 'Access denied - Admin only' });
  }

  const id = Number(req.params.id);
  dbExec('DELETE FROM decoy_credentials WHERE id = ?', [id]);
  persistDbToDisk();
  try {
    dbExec('DELETE FROM decoy_credentials WHERE id = ?', [id]);
    persistDbToDisk();
  } catch (_) {

  }
  res.json({ success: true, message: 'Decoy credential deleted' });
});

app.delete('/api/decoy-credentials', requireAuth, async (req, res) => {
  // Check if user is admin
  
  const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  if (!user || normalizeRole(user.role) !== 'Admin') {
    return res.status(403).json({ success: false, message: 'Access denied - Admin only' });
  }

  dbExec('DELETE FROM decoy_credentials', []);
  try {
    dbExec('DELETE FROM decoy_credentials', []);
    persistDbToDisk();
  } catch (_) {

  }
  res.json({ success: true, message: 'All decoy credentials cleared' });
});

// Decoy audit trail API (Admin only) - session summaries
app.get('/api/decoy-audit', requireAuth, async (req, res) => {
  try {
    
    const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
    if (!user || normalizeRole(user.role) !== 'Admin') {
      return res.status(403).json({ success: false, message: 'Access denied - Admin only' });
    }

    // Only count page views (not API calls) - filter out pages starting with '/api/'
    const sessions = dbAll(
      `SELECT
         session_id,
         username,
         MIN(timestamp) AS first_seen,
         MAX(timestamp) AS last_seen,
         COUNT(*) AS event_count,
         MAX(ip) AS ip
       FROM decoy_audit
       WHERE (page NOT LIKE '/api/%' OR page IS NULL) AND page != ''
       GROUP BY session_id, username
       ORDER BY last_seen DESC
       LIMIT 200`,
      []
    );
    res.json({ success: true, sessions: sessions || [] });
  } catch (error) {
    console.error('Error fetching decoy audit sessions:', error);
    res.status(500).json({ success: false, message: 'Error fetching decoy audit sessions: ' + error.message });
  }
});

// Decoy heatmap API (Admin only) - page access frequency
app.get('/api/decoy-heatmap', requireAuth, async (req, res) => {
  try {
    
    const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
    if (!user || normalizeRole(user.role) !== 'Admin') {
      return res.status(403).json({ success: false, message: 'Access denied - Admin only' });
    }

    // Get page access counts
    const pageStats = dbAll(
      `WITH normalized AS (
         SELECT
           CASE
             WHEN LOWER(TRIM(page)) LIKE '/%' THEN SUBSTR(LOWER(TRIM(page)), 2)
             ELSE LOWER(TRIM(page))
           END AS page_name,
           session_id,
           timestamp
         FROM decoy_audit
         WHERE page IS NOT NULL AND TRIM(page) != ''
       )
       SELECT
         page_name AS page,
         COUNT(*) as access_count,
         COUNT(DISTINCT session_id) as unique_sessions,
         MIN(timestamp) as first_access,
         MAX(timestamp) as last_access
       FROM normalized
       WHERE page_name IN (
         'dashboard',
         'users',
         'documents',
         'reports',
         'search',
         'sessions',
         'decoy-logins',
         'login'
       )
       GROUP BY page_name
       ORDER BY access_count DESC
       LIMIT 50`,
      []
    );

    // Get event type distribution
    const eventStats = dbAll(
      `SELECT 
         event_type, 
         COUNT(*) as count
       FROM decoy_audit 
       GROUP BY event_type 
       ORDER BY count DESC`,
      []
    );

    res.json({ 
      success: true, 
      pages: pageStats || [], 
      events: eventStats || [] 
    });
  } catch (error) {
    console.error('Error fetching decoy heatmap:', error);
    res.status(500).json({ success: false, message: 'Error fetching heatmap: ' + error.message });
  }
});

// Decoy audit trail API (Admin only) - per session details
app.get('/api/decoy-audit/:sessionId', requireAuth, async (req, res) => {
  try {
    
    const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
    if (!user || normalizeRole(user.role) !== 'Admin') {
      return res.status(403).json({ success: false, message: 'Access denied - Admin only' });
    }

    const sessionId = String(req.params.sessionId || '').trim();
    if (!sessionId) {
      return res.status(400).json({ success: false, message: 'sessionId is required' });
    }

    // Only show page views (not API calls) - filter out pages starting with '/api/'
    const events = dbAll(
      'SELECT id, timestamp, session_id, user_id, username, event_type, page, details, ip, user_agent FROM decoy_audit WHERE session_id = ? AND (page NOT LIKE \'/api/%\' OR page IS NULL) AND page != \'\' ORDER BY timestamp DESC LIMIT 1000',
      [sessionId]
    );
    res.json({ success: true, events: events || [] });
  } catch (error) {
    console.error('Error fetching decoy audit details:', error);
    res.status(500).json({ success: false, message: 'Error fetching decoy audit details: ' + error.message });
  }
});

// Users API
app.get('/api/users', requireAuth, async (req, res) => {
  if (!dbReady || !db) {
    return res.status(503).json({ success: false, message: 'Server is starting, please retry.' });
  }
  const users = dbAll(
    'SELECT id, username, email, role, status, last_login, created_at FROM users ORDER BY id ASC',
    []
  );
  res.json({ success: true, users });
});

app.post('/api/users', requireAuth, blockFakeSessions, async (req, res) => {
  if (!dbReady || !db) {
    return res.status(503).json({ success: false, message: 'Server is starting, please retry.' });
  }
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim();
  const role = String(req.body?.role || 'User').trim();
  const status = String(req.body?.status || 'Active').trim();
  const password = String(req.body?.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'username and password are required' });
  }

  // Use SQLite database
  const creator = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  if (!creator) return res.status(403).json({ success: false, message: 'Access denied' });
  if (!canAssignRole(creator.role, role)) {
    return res.status(403).json({ success: false, message: 'You are not allowed to assign that role' });
  }

  // Check strong passwords setting
  const strongPasswordsSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['strong_passwords']);
  const strongPasswordsEnabled = strongPasswordsSetting?.value === 'true';
  
  if (strongPasswordsEnabled) {
    const validation = validateStrongPassword(password);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.message });
    }
  }

  const hash = bcrypt.hashSync(password, 10);
  try {
    const createdAt = nowIso();
    // Use SQLite for create (SQLite doesn't have insertId, we'll use INSERT and query back)
    dbExec(
      'INSERT INTO users (username, email, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [username, email || null, hash, normalizeRole(role), status || 'Active', createdAt]
    );
    persistDbToDisk();
    
    // Get the created user
    const createdUser = dbGet('SELECT id FROM users WHERE username = ? ORDER BY created_at DESC LIMIT 1', [username]);
    const createdId = createdUser?.id || null;
    
    if (createdId) {
      const cached = {
        id: createdId,
        username,
        email: email || null,
        password_hash: hash,
        role: normalizeRole(role),
        status: status || 'Active',
        last_login: null,
        created_at: createdAt
      };
      userCacheById.set(cached.id, cached);
      userCacheByUsername.set(cached.username, cached);
    }
    logActivity(req, 'user_create', 'users', { username, email, role, status });
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ success: false, message: 'User already exists or invalid data' });
  }
});

app.put('/api/users/:id', requireAuth, blockFakeSessions, async (req, res) => {
  if (!dbReady || !db) {
    return res.status(503).json({ success: false, message: 'Server is starting, please retry.' });
  }
  const id = Number(req.params.id);
  const email = req.body?.email != null ? String(req.body.email).trim() : null;
  const role = req.body?.role != null ? String(req.body.role).trim() : null;
  const status = req.body?.status != null ? String(req.body.status).trim() : null;
  const password = req.body?.password != null ? String(req.body.password).trim() : null;

  // Use SQLite database
  const existing = dbGet('SELECT id, username FROM users WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ success: false, message: 'User not found' });

  if (role != null) {
    const creator = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
    if (!creator) return res.status(403).json({ success: false, message: 'Access denied' });
    if (!canAssignRole(creator.role, role)) {
      return res.status(403).json({ success: false, message: 'You are not allowed to assign that role' });
    }
  }

  // Check strong passwords setting when password is being updated
  if (password) {
    const strongPasswordsSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['strong_passwords']);
    const strongPasswordsEnabled = strongPasswordsSetting?.value === 'true';
    
    if (strongPasswordsEnabled) {
      const validation = validateStrongPassword(password);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: validation.message });
      }
    }
  }

  // Update in SQLite only
  try {
    if (email != null) dbExec('UPDATE users SET email = ? WHERE id = ?', [email || null, id]);
    if (role != null) dbExec('UPDATE users SET role = ? WHERE id = ?', [normalizeRole(role), id]);
    if (status != null) dbExec('UPDATE users SET status = ? WHERE id = ?', [status || 'Active', id]);
    if (password) dbExec('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(password, 10), id]);
    persistDbToDisk();
  } catch (err) {
    return res.status(400).json({ success: false, message: 'Failed to update user' });
  }

  const cached = dbGet(
    'SELECT id, username, email, password_hash, role, status, last_login, created_at FROM users WHERE id = ?',
    [id]
  );
  if (cached) {
    userCacheById.set(cached.id, cached);
    userCacheByUsername.set(cached.username, cached);
  }
  logActivity(req, 'user_update', 'users', { id, username: existing.username });
  res.json({ success: true });
});

app.delete('/api/users/:id', requireAuth, blockFakeSessions, async (req, res) => {
  if (!dbReady || !db) {
    return res.status(503).json({ success: false, message: 'Server is starting, please retry.' });
  }
  const id = Number(req.params.id);
  // Use SQLite database
  const existing = dbGet('SELECT id, username FROM users WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ success: false, message: 'User not found' });
  if (existing.username === 'admin') {
    return res.status(400).json({ success: false, message: 'Cannot delete default admin user' });
  }
  
  try {
    dbExec('DELETE FROM users WHERE id = ?', [id]);
    persistDbToDisk();
  } catch (err) {
    return res.status(400).json({ success: false, message: 'Failed to delete user' });
  }
  
  userCacheById.delete(id);
  userCacheByUsername.delete(existing.username);
  logActivity(req, 'user_delete', 'users', { id, username: existing.username });
  res.json({ success: true });
});

// Documents API (uploads)
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const safeBase = String(path.parse(file.originalname).name || 'file')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 60);
    const ext = String(path.extname(file.originalname || '')).slice(0, 10);
    cb(null, `${Date.now()}_${safeBase}${ext}`);
  }
});

// Create upload middleware with dynamic size limit from settings
function getUploadMiddleware() {
  let maxSizeMB = 10; // Default
  
  try {
    if (dbReady && db) {
      const setting = dbGet('SELECT value FROM settings WHERE key = ?', ['max_upload_size_mb']);
      if (setting && setting.value) {
        const parsed = parseInt(setting.value);
        if (!isNaN(parsed) && parsed > 0) {
          maxSizeMB = parsed;
        }
      }
    }
  } catch (err) {
    console.error('Error reading max_upload_size_mb:', err);
  }
  
  const maxSizeBytes = maxSizeMB * 1024 * 1024;

  
  return multer({
    storage,
    limits: { fileSize: maxSizeBytes },
    fileFilter: function(req, file, cb) {
      // Double-check file size before processing
      if (req.headers['content-length']) {
        const contentLength = parseInt(req.headers['content-length']);
        if (contentLength > maxSizeBytes) {
          console.log(`[Storage] File rejected: ${file.originalname} (${contentLength} bytes > ${maxSizeBytes} bytes)`);
          return cb(new Error(`File size ${(contentLength / (1024 * 1024)).toFixed(2)}MB exceeds maximum allowed size of ${maxSizeMB}MB`));
        }
      }
      cb(null, true);
    }
  });
}

const upload = getUploadMiddleware();

app.get('/api/documents', requireAuth, (req, res) => {
  const documents = dbAll(
    'SELECT id, name, mime_type, size_bytes, uploaded_at, folder, stored_path, uploaded_by FROM documents ORDER BY uploaded_at DESC',
    []
  );
  const mapped = documents.map((doc) => {
    const uploader = getCachedUserById(doc.uploaded_by);
    return { ...doc, username: uploader ? uploader.username : '' };
  });
  res.json({ success: true, documents: mapped });
});

app.post('/api/documents/folder', requireAuth, blockFakeSessions, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const folder = String(req.body?.folder || '').trim();
  if (!name) return res.status(400).json({ success: false, message: 'Folder name required' });
  dbExec(
    'INSERT INTO documents (name, mime_type, size_bytes, stored_path, uploaded_by, uploaded_at, folder) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [name, 'folder', 0, null, req.session.userId, nowIso(), folder]
  );
  persistDbToDisk();
  logActivity(req, 'folder_create', 'documents', { name, folder });
  res.json({ success: true });
});

// Auto-delete old files scheduler
function scheduleAutoDeleteOldFiles() {
  // Clear existing interval
  if (autoDeleteInterval) {
    clearInterval(autoDeleteInterval);
    autoDeleteInterval = null;
  }
  
  try {
    if (!dbReady || !db) return;
    
    const autoDeleteSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['auto_delete_old_files']);
    const autoDeleteEnabled = autoDeleteSetting?.value === 'true';
    
    if (!autoDeleteEnabled) {
  
      return;
    }
    
    const autoDeleteDaysSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['auto_delete_days']);
    const autoDeleteDays = Number(autoDeleteDaysSetting?.value || 90);
    
    // Run once per hour
    const interval = setInterval(() => {
      try {
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - autoDeleteDays);
        const cutoffIso = cutoffDate.toISOString();
        
        const oldFiles = dbAll(
          'SELECT id, stored_path FROM documents WHERE uploaded_at < ? AND mime_type != ? AND stored_path IS NOT NULL',
          [cutoffIso, 'folder']
        );
        
        if (oldFiles.length > 0) {
          console.log(`[Auto-Delete] Found ${oldFiles.length} files older than ${autoDeleteDays} days`);
          
          oldFiles.forEach((doc) => {
            try {
              const filePath = path.join(uploadsDir, doc.stored_path);
              if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                console.log(`[Auto-Delete] Deleted: ${doc.stored_path}`);
              }
              dbExec('DELETE FROM documents WHERE id = ?', [doc.id]);
            } catch (err) {
              console.error(`[Auto-Delete] Error deleting ${doc.stored_path}:`, err);
            }
          });
          
          persistDbToDisk();
          console.log(`[Auto-Delete] Deleted ${oldFiles.length} file(s) from database`);
        }
      } catch (err) {
        console.error('[Auto-Delete] Error in cleanup routine:', err);
      }
    }, 60 * 60 * 1000); // Run every hour
    
    autoDeleteInterval = interval;
    console.log(`✓ Auto-delete scheduler enabled: Delete files older than ${autoDeleteDays} days`);
  } catch (err) {
    console.error('[Auto-Delete] Error setting up scheduler:', err);
  }
}


// Validate file extension against allowed types
function isFileTypeAllowed(filename) {
  try {
    if (!dbReady || !db) return true; // Allow if DB not ready
    
    const allowedTypesSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['allowed_file_types']);
    if (!allowedTypesSetting || !allowedTypesSetting.value) return true;
    
    const allowedTypesStr = String(allowedTypesSetting.value);
    if (!allowedTypesStr.trim()) return true;
    
    const ext = String(path.extname(filename || '')).toLowerCase().replace(/^\./, '');
    const allowedTypes = allowedTypesStr.split(',').map(t => t.trim().toLowerCase()).filter(t => t);
    
    const isAllowed = allowedTypes.length === 0 || allowedTypes.includes(ext);
    
    console.log(`[FileType] Checking "${filename}" - ext: "${ext}", allowed: ${isAllowed}`);
    return isAllowed;
  } catch (err) {
    console.error('[FileType] Error validating file type:', err);
    return true; // Allow on error
  }
}

app.post('/api/documents/upload', requireAuth, blockFakeSessions, (req, res) => {
  // Get fresh upload middleware with current settings
  const currentUpload = getUploadMiddleware();
  
  currentUpload.single('file')(req, res, (err) => {
    if (err) {
      console.error('Upload error:', err.message);
      return res.status(400).json({ success: false, message: err.message });
    }
    
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' });
    
    // Check allowed file types
    if (!isFileTypeAllowed(req.file.originalname)) {
      console.warn(`[FileType] File rejected: ${req.file.originalname}`);
      // Delete the uploaded file since it's not allowed
      try {
        fs.unlinkSync(path.join(uploadsDir, req.file.filename));
      } catch (e) {}
      
      const ext = path.extname(req.file.originalname).toLowerCase();
      const allowedTypesSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['allowed_file_types']);
      const allowedTypes = allowedTypesSetting?.value || 'pdf,doc,docx,xlsx,txt,jpg,png';
      
      return res.status(400).json({
        success: false,
        message: `File type '${ext}' is not allowed. Allowed types: ${allowedTypes}`
      });
    }
    
    const folder = String(req.body?.folder || '').trim();
    
    console.log('Upload request - File:', req.file.originalname, 'Size:', req.file.size, 'User ID:', req.session.userId);
    
    try {
      dbExec(
        'INSERT INTO documents (name, mime_type, size_bytes, stored_path, uploaded_by, uploaded_at, folder) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          req.file.originalname,
          req.file.mimetype || null,
          Number(req.file.size || 0),
          req.file.filename,
          req.session.userId,
          nowIso(),
          folder
        ]
      );
      console.log('Document inserted into database');
      
      persistDbToDisk();
      console.log('Database persisted');
      
      logActivity(req, 'document_upload', 'documents', { name: req.file.originalname, folder, sizeBytes: req.file.size });
      console.log('Activity logged');
      
      res.json({ success: true });
    } catch (err) {
      console.error('Error uploading document:', err);
      res.status(500).json({ success: false, message: 'Upload failed: ' + err.message });
    }
  });
});

app.put('/api/documents/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const doc = dbGet('SELECT id, name FROM documents WHERE id = ?', [id]);
  if (!doc) return res.status(404).json({ success: false, message: 'Not found' });
  const name = req.body?.name != null ? String(req.body.name).trim() : null;
  const folder = req.body?.folder != null ? String(req.body.folder).trim() : null;
  if (name != null) dbExec('UPDATE documents SET name = ? WHERE id = ?', [name || doc.name, id]);
  if (folder != null) dbExec('UPDATE documents SET folder = ? WHERE id = ?', [folder || '', id]);
  persistDbToDisk();
  logActivity(req, 'document_update', 'documents', { id });
  res.json({ success: true });
});

app.get('/api/documents/:id/download', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  console.log('Download request for doc ID:', id, 'Session:', req.session?.userId, 'Path:', req.path);
  const doc = dbGet('SELECT id, name, stored_path FROM documents WHERE id = ?', [id]);
  if (!doc) return res.status(404).send('Not found');
  if (!doc.stored_path) return res.status(400).send('No file available');
  const full = path.join(uploadsDir, doc.stored_path);
  console.log('File path:', full, 'Exists:', fs.existsSync(full));
  if (!fs.existsSync(full)) return res.status(404).send('File missing');
  logActivity(req, 'document_download', 'documents', { id, name: doc.name });
  console.log('Sending file:', doc.name);
  
  // Set proper headers for file download
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.name)}"`);
  res.setHeader('Content-Length', fs.statSync(full).size);
  
  // Send file using pipe
  const fileStream = fs.createReadStream(full);
  fileStream.pipe(res);
  fileStream.on('error', (err) => {
    console.error('File streaming error:', err);
    res.status(500).send('Error reading file');
  });
});

app.get('/api/documents/:id/view', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  console.log('View request for doc ID:', id, 'Session:', req.session?.userId, 'Path:', req.path);
  const doc = dbGet('SELECT id, name, stored_path FROM documents WHERE id = ?', [id]);
  if (!doc) return res.status(404).send('Not found');
  if (!doc.stored_path) return res.status(400).send('No file available');
  const full = path.join(uploadsDir, doc.stored_path);
  console.log('File path:', full, 'Exists:', fs.existsSync(full));
  if (!fs.existsSync(full)) return res.status(404).send('File missing');
  logActivity(req, 'document_view', 'documents', { id, name: doc.name });
  console.log('Viewing file:', doc.name);
  
  // Detect content type from file extension
  const ext = path.extname(doc.name).toLowerCase();
  let contentType = 'application/octet-stream';
  const mimeTypes = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.txt': 'text/plain',
    '.html': 'text/html',
    '.htm': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.xml': 'application/xml',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  };
  if (mimeTypes[ext]) contentType = mimeTypes[ext];
  
  // Set proper headers for inline viewing
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.name)}"`);
  res.setHeader('Content-Length', fs.statSync(full).size);
  
  // Send file using pipe
  const fileStream = fs.createReadStream(full);
  fileStream.pipe(res);
  fileStream.on('error', (err) => {
    console.error('File streaming error:', err);
    res.status(500).send('Error reading file');
  });
});

app.delete('/api/documents/:id', requireAuth, blockFakeSessions, (req, res) => {
  try {
    const id = Number(req.params.id);
    console.log('Delete request for document ID:', id);
    
    const doc = dbGet('SELECT id, name, stored_path FROM documents WHERE id = ?', [id]);
    console.log('Found document:', doc);
    
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });
    
    if (doc.stored_path) {
      const full = path.join(uploadsDir, doc.stored_path);
      try {
        if (fs.existsSync(full)) {
          fs.unlinkSync(full);
          console.log('Deleted file:', full);
        }
      } catch (err) {
        console.error('Error deleting file:', err);
      }
    }
    
    dbExec('DELETE FROM documents WHERE id = ?', [id]);
    console.log('Deleted from database');
    
    persistDbToDisk();
    console.log('Persisted database');
    
    logActivity(req, 'document_delete', 'documents', { id, name: doc.name });
    return res.json({ success: true, message: 'Document deleted successfully' });
  } catch (err) {
    console.error('Error in delete handler:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete document: ' + err.message });
  }
});

// Settings API
app.get('/api/settings', requireAuth, (req, res) => {
  const rows = dbAll('SELECT key, value FROM settings', []);
  const settings = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json({ success: true, settings });
});

app.post('/api/settings', requireAuth, blockFakeSessions, (req, res) => {
  const allowed = new Set([
    'system_name',
    'strong_passwords',
    'session_timeout',
    'session_timeout_minutes',
    'email_notifications',
    'system_alerts',
    'sms_notifications',
    'notification_email',
    'backup_frequency',
    'automatic_backups',
    'backup_location',
    'max_upload_size_mb',
    'allowed_file_types',
    'auto_delete_old_files',
    'auto_delete_days',
    'enable_audit_logs',
    'log_retention_days',
    'log_api_calls',
    'log_file_operations'
  ]);
  const incoming = req.body || {};
  let backupSettingsChanged = false;
  let autoDeleteSettingsChanged = false;
  
  for (const k of Object.keys(incoming)) {
    if (!allowed.has(k)) continue;
    dbExec('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [k, String(incoming[k])]);
    
    // Track if backup settings changed
    if (k === 'automatic_backups' || k === 'backup_frequency') {
      backupSettingsChanged = true;
    }
    
    // Track if auto-delete settings changed
    if (k === 'auto_delete_old_files' || k === 'auto_delete_days') {
      autoDeleteSettingsChanged = true;
    }
  }
  persistDbToDisk();
  
  // Restart automatic backups if settings changed
  if (backupSettingsChanged) {
    setTimeout(() => scheduleAutomaticBackups(), 1000);
  }
  
  // Restart auto-delete if settings changed
  if (autoDeleteSettingsChanged) {
    setTimeout(() => scheduleAutoDeleteOldFiles(), 1000);
  }
  
  logActivity(req, 'settings_save', 'settings', { keys: Object.keys(incoming) });
  res.json({ success: true });
});

app.get('/api/system/status', requireAuth, (req, res) => {
  try {
    const uptimeSeconds = Math.floor(process.uptime());
    const dbStatus = dbReady && db ? 'connected' : 'connecting';

    const mem = process.memoryUsage();
    const heapUsedMB = Math.round(mem.heapUsed / (1024 * 1024));
    const heapTotalMB = Math.max(1, Math.round(mem.heapTotal / (1024 * 1024)));
    const memPercent = Math.min(100, Math.round((heapUsedMB / heapTotalMB) * 100));

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const sysMem = totalMem - freeMem;
    const sysMemPercent = totalMem ? Math.round((sysMem / totalMem) * 100) : 0;

    const storageBytes = Number(
      dbGet('SELECT COALESCE(SUM(size_bytes), 0) AS b FROM documents WHERE stored_path IS NOT NULL')?.b || 0
    );
    const storageTotal = Math.round(storageBytes / (1024 * 1024));
    const perFileLimitMB = Number(dbGet('SELECT value FROM settings WHERE key = ?', ['max_upload_size_mb'])?.value || 10);
    const storageLimitMB = Math.max(100, perFileLimitMB * 100);
    const storagePercent = Math.min(100, Math.round((storageTotal / storageLimitMB) * 100));

    const cpuLoad = os.loadavg();
    const cpuCount = os.cpus().length;
    const cpuPercent = cpuCount ? Math.round((cpuLoad[0] / cpuCount) * 100) : 0;

    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const errorCount = Number(
      dbGet('SELECT COUNT(*) AS c FROM activity_log WHERE event_type = ? AND timestamp >= ?', ['error', sinceIso])?.c || 0
    );

    const maxPercent = Math.max(storagePercent, memPercent, sysMemPercent, cpuPercent);
    let overall = 'healthy';
    if (maxPercent > 90) overall = 'critical';
    else if (maxPercent > 75) overall = 'warning';
    const healthScore = Math.max(0, 100 - maxPercent);

    res.json({
      success: true,
      status: {
        overall: overall,
        healthScore: healthScore,
        server: { status: 'online', uptimeSeconds: uptimeSeconds },
        database: { status: dbStatus },
        storage: {
          total: storageTotal,
          percent: storagePercent,
          status: storagePercent > 90 ? 'critical' : storagePercent > 75 ? 'warning' : 'healthy'
        },
        memory: {
          heapUsed: heapUsedMB,
          heapTotal: heapTotalMB,
          percent: memPercent,
          status: memPercent > 90 ? 'critical' : memPercent > 75 ? 'warning' : 'healthy'
        },
        system: {
          totalMem: Math.round(totalMem / (1024 * 1024)),
          usedMem: Math.round(sysMem / (1024 * 1024)),
          freeMem: Math.round(freeMem / (1024 * 1024)),
          percent: sysMemPercent,
          cpuLoad: cpuLoad[0].toFixed(2),
          cpuCount: cpuCount,
          cpuPercent: cpuPercent,
          status: sysMemPercent > 90 ? 'critical' : sysMemPercent > 75 ? 'warning' : 'healthy'
        },
        network: { status: 'online' },
        activeSessions: Array.from(activeSessions.values()),
        errors24h: errorCount,
        timestamp: new Date().toISOString()
      }
    });
  } catch (err) {
    console.error('Error getting system status:', err);
    res.status(500).json({
      success: false,
      message: err.message,
      status: {
        overall: 'error',
        server: { status: 'error' }
      }
    });
  }
});

// Dashboard stats / activity API
app.get('/api/stats', requireAuth, async (req, res) => {
  
  const activeUsers = Number(
    (dbGet("SELECT COUNT(*) AS c FROM users WHERE status = 'Active'"))?.c || 0
  );
  const totalUsers = Number((dbGet('SELECT COUNT(*) AS c FROM users'))?.c || 0);
  const documents = Number(dbGet('SELECT COUNT(*) AS c FROM documents')?.c || 0);
  const thresholdIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  
  // Count only real successful logins (not decoy logins)
  const realLogins24h = Number(
    dbGet('SELECT COUNT(*) AS c FROM auth_events WHERE success = 1 AND timestamp >= ?', [thresholdIso])?.c || 0
  );
  
  // Count decoy logins in last 24h
  const decoyLogins24h = Number(
    dbGet("SELECT COUNT(DISTINCT session_id) AS c FROM decoy_audit WHERE event_type = 'decoy_login' AND timestamp >= ?", [thresholdIso])?.c || 0
  );
  
  const logins24h = realLogins24h + decoyLogins24h;
  const uptimeSeconds = Math.floor(process.uptime());
  res.json({
    success: true,
    stats: { 
      activeUsers, 
      totalUsers, 
      documents, 
      logins24h, 
      realLogins24h,
      decoyLogins24h,
      uptimeSeconds, 
      dbReady: !!dbReady 
    }
  });
});

app.get('/api/activity/recent', requireAuth, (req, res) => {
  const limit = Math.max(1, Math.min(20, Number(req.query.limit || 8)));
  const rows = dbAll(
    'SELECT timestamp, event_type, page, details FROM activity_log ORDER BY timestamp DESC LIMIT ?',
    [limit]
  );
  res.json({ success: true, activity: rows });
});

// Search API
app.get('/api/search', requireAuth, async (req, res) => {
  
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ success: true, q, users: [], documents: [], activity: [] });
  const like = `%${q}%`;
  const users = dbAll(
    'SELECT id, username, email, role, status, last_login FROM users WHERE username LIKE ? OR email LIKE ? ORDER BY id ASC LIMIT 25',
    [like, like]
  );
  const documents = dbAll(
    'SELECT id, name, mime_type, size_bytes, uploaded_at, folder, stored_path, uploaded_by FROM documents WHERE name LIKE ? OR folder LIKE ? ORDER BY uploaded_at DESC LIMIT 25',
    [like, like]
  );
  const documentsWithUser = documents.map((doc) => {
    const uploader = getCachedUserById(doc.uploaded_by);
    return { ...doc, username: uploader ? uploader.username : '' };
  });
  const activity = dbAll(
    'SELECT timestamp, event_type, page, details FROM activity_log WHERE event_type LIKE ? OR page LIKE ? OR details LIKE ? ORDER BY timestamp DESC LIMIT 25',
    [like, like, like]
  );
  res.json({ success: true, q, users, documents: documentsWithUser, activity });
});

// Admin Session Management APIs
app.get('/api/admin/sessions', requireAuth, async (req, res) => {
  // Only admins can view sessions
  
  const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  if (!user || (user.role !== 'Administrator' && user.role !== 'Admin')) {
    return res.status(403).json({ success: false, message: 'Access denied - admin only' });
  }
  
  const sessions = Array.from(activeSessions.values()).map(s => ({
    ...s,
    isCurrentSession: s.sessionId === req.sessionID
  }));
  
  res.json({ success: true, sessions });
});

app.delete('/api/admin/sessions/:sessionId', requireAuth, async (req, res) => {
  // Only admins can terminate sessions
  
  const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  if (!user || (user.role !== 'Administrator' && user.role !== 'Admin')) {
    return res.status(403).json({ success: false, message: 'Access denied - admin only' });
  }
  
  const sessionId = String(req.params.sessionId);
  const session = activeSessions.get(sessionId);
  
  if (!session) {
    return res.status(404).json({ success: false, message: 'Session not found' });
  }
  
  // Prevent terminating own session
  if (sessionId === req.sessionID) {
    return res.status(400).json({ success: false, message: 'Cannot terminate your own session' });
  }
  
  // Remove session from active sessions map
  activeSessions.delete(sessionId);
  
  // Destroy the session in the session store
  sessionStore.destroy(sessionId, (err) => {
    if (err) {
      console.error('Error destroying session:', err);
    }
  });
  
  logActivity(req, 'session_terminate', 'sessions', { 
    terminatedSessionId: sessionId,
    username: session.username,
    ip: session.ip
  });
  
  res.json({ success: true, message: 'Session terminated' });
});

// Reports APIs
app.get('/api/reports/summary', requireAuth, (req, res) => {
  const totalLogins = Number(dbGet('SELECT COUNT(*) AS c FROM auth_events WHERE success = 1')?.c || 0);
  const failedLogins = Number(dbGet('SELECT COUNT(*) AS c FROM auth_events WHERE success = 0')?.c || 0);
  const events24h = Number(
    dbGet('SELECT COUNT(*) AS c FROM activity_log WHERE timestamp >= ?', [
      new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    ])?.c || 0
  );
  const docs = Number(dbGet('SELECT COUNT(*) AS c FROM documents WHERE stored_path IS NOT NULL')?.c || 0);
  const uploads24h = Number(
    dbGet('SELECT COUNT(*) AS c FROM activity_log WHERE event_type = ? AND timestamp >= ?', [
      'document_upload',
      new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    ])?.c || 0
  );
  const storageBytes = Number(dbGet('SELECT COALESCE(SUM(size_bytes), 0) AS b FROM documents WHERE stored_path IS NOT NULL')?.b || 0);
  const uptimeSeconds = Math.floor(process.uptime());
  
  console.log('Reports Summary:', { docs, uploads24h, events24h });
  
  res.json({
    success: true,
    summary: { totalLogins, failedLogins, events24h, documents: docs, uploads24h, storageBytes, uptimeSeconds }
  });
});

app.get('/api/reports/detail', requireAuth, (req, res) => {
  const type = String(req.query.type || '');
  const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50)));
  if (type === 'user-activity') {
    const rows = dbAll(
      'SELECT timestamp, event_type, page, details FROM activity_log ORDER BY timestamp DESC LIMIT ?',
      [limit]
    );
    return res.json({ success: true, type, rows });
  }
  if (type === 'auth-events') {
    const rows = dbAll(
      'SELECT timestamp, username, success, ip FROM auth_events ORDER BY timestamp DESC LIMIT ?',
      [limit]
    );
    return res.json({ success: true, type, rows });
  }
  if (type === 'documents') {
    const rows = dbAll(
      'SELECT uploaded_at AS timestamp, name, mime_type, size_bytes, folder FROM documents ORDER BY uploaded_at DESC LIMIT ?',
      [limit]
    );
    return res.json({ success: true, type, rows });
  }
  if (type === 'document-uploads') {
    const rows = dbAll(
      'SELECT id, uploaded_at, name, size_bytes, uploaded_by FROM documents WHERE stored_path IS NOT NULL ORDER BY uploaded_at DESC LIMIT ?',
      [limit]
    ).map((doc) => {
      const uploader = getCachedUserById(doc.uploaded_by);
      return { ...doc, username: uploader ? uploader.username : '' };
    });
    const total = Number(dbGet('SELECT COUNT(*) AS c FROM documents WHERE stored_path IS NOT NULL')?.c || 0);
    return res.json({ success: true, type, rows, total });
  }
  return res.status(400).json({ success: false, message: 'Unknown report type' });
});

app.get('/api/reports/export', requireAuth, (req, res) => {
  const type = String(req.query.type || '');
  if (type === 'auth-events') {
    const rows = dbAll('SELECT timestamp, username, success, ip, user_agent FROM auth_events ORDER BY timestamp DESC', []);
    const header = 'timestamp,username,success,ip,user_agent\n';
    const csv =
      header +
      rows
        .map((r) =>
          [r.timestamp, r.username, r.success, r.ip, r.user_agent]
            .map((v) => {
              const s = v == null ? '' : String(v);
              return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
            })
            .join(',')
        )
        .join('\n') +
      '\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="auth-events.csv"');
    return res.send(csv);
  }
  if (type === 'user-activity') {
    const rows = dbAll('SELECT timestamp, event_type, page, details, ip FROM activity_log ORDER BY timestamp DESC', []);
    const header = 'timestamp,event_type,page,details,ip\n';
    const csv =
      header +
      rows
        .map((r) =>
          [r.timestamp, r.event_type, r.page, r.details, r.ip]
            .map((v) => {
              const s = v == null ? '' : String(v);
              return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
            })
            .join(',')
        )
        .join('\n') +
      '\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="user-activity.csv"');
    return res.send(csv);
  }
  if (type === 'documents') {
    const rows = dbAll(
      'SELECT uploaded_at, name, mime_type, size_bytes, folder FROM documents ORDER BY uploaded_at DESC',
      []
    );
    const header = 'uploaded_at,name,mime_type,size_bytes,folder\n';
    const csv =
      header +
      rows
        .map((r) =>
          [r.uploaded_at, r.name, r.mime_type, r.size_bytes, r.folder]
            .map((v) => {
              const s = v == null ? '' : String(v);
              return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
            })
            .join(',')
        )
        .join('\n') +
      '\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="documents.csv"');
    return res.send(csv);
  }
  if (type === 'document-uploads') {
    const rows = dbAll(
      'SELECT uploaded_at, name, size_bytes, uploaded_by FROM documents WHERE mime_type != ? ORDER BY uploaded_at DESC',
      ['folder']
    ).map((doc) => {
      const uploader = getCachedUserById(doc.uploaded_by);
      return { ...doc, username: uploader ? uploader.username : '' };
    });
    const header = 'uploaded_at,name,size_bytes,username\n';
    const csv =
      header +
      rows
        .map((r) =>
          [r.uploaded_at, r.name, r.size_bytes, r.username || 'Unknown']
            .map((v) => {
              const s = v == null ? '' : String(v);
              return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
            })
            .join(',')
        )
        .join('\n') +
      '\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="document-uploads.csv"');
    return res.send(csv);
  }
  if (type === 'system') {
    const uptimeSeconds = Math.floor(process.uptime());
    const dbOk = dbReady ? 'OK' : 'Starting';
    const header = 'metric,value\n';
    const csv = header + `uptime_seconds,${uptimeSeconds}\ndatabase,${dbOk}\n`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="system.csv"');
    return res.send(csv);
  }
  return res.status(400).json({ success: false, message: 'Unknown export type' });
});

// Pages (protected)
app.get('/', (req, res) => {
  if (req.session?.userId) return res.redirect(withInstancePath(req, '/dashboard'));
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/dashboard', requireAuth, (req, res) => {
  logPageView(req, 'dashboard');
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});
app.get('/users', requireAuth, (req, res) => {
  logPageView(req, 'users');
  res.sendFile(path.join(__dirname, 'public', 'users.html'));
});
app.get('/documents', requireAuth, (req, res) => {
  logPageView(req, 'documents');
  res.sendFile(path.join(__dirname, 'public', 'documents.html'));
});
app.get('/settings', requireAuth, (req, res) => {
  logPageView(req, 'settings');
  res.sendFile(path.join(__dirname, 'public', 'settings.html'));
});
app.get('/decoy-logins', requireAuth, (req, res) => {
  logPageView(req, 'decoy-logins');
  res.sendFile(path.join(__dirname, 'public', 'decoy-logins.html'));
});
app.get('/reports', requireAuth, (req, res) => {
  logPageView(req, 'reports');
  res.sendFile(path.join(__dirname, 'public', 'reports.html'));
});
app.get('/search', requireAuth, (req, res) => {
  logPageView(req, 'search');
  res.sendFile(path.join(__dirname, 'public', 'search.html'));
});
app.get('/report', requireAuth, (req, res) => {
  logPageView(req, 'report');
  res.sendFile(path.join(__dirname, 'public', 'report.html'));
});
app.get('/sessions', requireAuth, async (req, res) => {
  // Check if user is admin
  if (!dbReady || !db) {
    return res.status(503).redirect(withInstancePath(req, '/dashboard'));
  }
  const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
  if (!user || (user.role !== 'Administrator' && user.role !== 'Admin')) {
    return res.status(403).redirect(withInstancePath(req, '/dashboard'));
  }
  logPageView(req, 'sessions');
  res.sendFile(path.join(__dirname, 'public', 'sessions.html'));
});

// Backup functionality
const backupsDir = path.join(__dirname, 'backups');
if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir);

function createBackup() {
  try {
    if (!dbReady || !db) {
      console.log('⚠ Database not ready, skipping backup');
      return { success: false, message: 'Database not ready' };
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0] + '_' + 
                      new Date().toISOString().replace(/[:.]/g, '-').split('T')[1].substring(0, 8);
    const backupFileName = `backup_${timestamp}.sqlite3`;
    
    // Get backup location from settings
    const locationSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['backup_location']);
    let backupDir = locationSetting?.value || '/backups';
    
    // Use absolute path or default to backups folder
    if (!path.isAbsolute(backupDir)) {
      backupDir = path.join(__dirname, backupDir.replace(/^\//, ''));
    }
    
    // Ensure backup directory exists
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    
    const backupPath = path.join(backupDir, backupFileName);
    
    // Export database and write to backup file
    const data = db.export();
    fs.writeFileSync(backupPath, Buffer.from(data));
    
    const sizeBytes = fs.statSync(backupPath).size;
    const sizeMB = (sizeBytes / (1024 * 1024)).toFixed(2);
    
    console.log(`✓ Backup created: ${backupFileName} (${sizeMB} MB)`);
    
    return {
      success: true,
      fileName: backupFileName,
      path: backupPath,
      size: sizeBytes,
      timestamp: new Date().toISOString()
    };
  } catch (err) {
    console.error('✗ Backup failed:', err);
    return { success: false, message: err.message };
  }
}

// API endpoint for manual backup
app.post('/api/backup/create', requireAuth, (req, res) => {
  const result = createBackup();
  if (result.success) {
    logActivity(req, 'backup_created', 'settings', { fileName: result.fileName });
    res.json(result);
  } else {
    res.status(500).json(result);
  }
});

// API endpoint to list backups
app.get('/api/backup/list', requireAuth, (req, res) => {
  try {
    const locationSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['backup_location']);
    let backupDir = locationSetting?.value || '/backups';
    
    if (!path.isAbsolute(backupDir)) {
      backupDir = path.join(__dirname, backupDir.replace(/^\//, ''));
    }
    
    if (!fs.existsSync(backupDir)) {
      return res.json({ success: true, backups: [] });
    }
    
    const files = fs.readdirSync(backupDir);
    const backups = files
      .filter(f => f.startsWith('backup_') && f.endsWith('.sqlite3'))
      .map(f => {
        const fullPath = path.join(backupDir, f);
        const stats = fs.statSync(fullPath);
        return {
          fileName: f,
          size: stats.size,
          created: stats.birthtime.toISOString(),
          modified: stats.mtime.toISOString()
        };
      })
      .sort((a, b) => new Date(b.created) - new Date(a.created));
    
    res.json({ success: true, backups });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// API endpoint to download backup
app.get('/api/backup/download/:filename', requireAuth, (req, res) => {
  try {
    const fileName = req.params.filename;
    if (!fileName.startsWith('backup_') || !fileName.endsWith('.sqlite3')) {
      return res.status(400).json({ success: false, message: 'Invalid backup file' });
    }
    
    const locationSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['backup_location']);
    let backupDir = locationSetting?.value || '/backups';
    
    if (!path.isAbsolute(backupDir)) {
      backupDir = path.join(__dirname, backupDir.replace(/^\//, ''));
    }
    
    const filePath = path.join(backupDir, fileName);
    
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'Backup file not found' });
    }
    
    logActivity(req, 'backup_downloaded', 'settings', { fileName });
    res.download(filePath);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Automatic backup scheduler
let backupInterval = null;
let autoDeleteInterval = null;

function scheduleAutomaticBackups() {
  if (backupInterval) {
    clearInterval(backupInterval);
    backupInterval = null;
  }
  
  if (!dbReady || !db) return;
  
  const autoBackupSetting = dbGet('SELECT value FROM settings WHERE key = ?', ['automatic_backups']);
  const autoBackupEnabled = autoBackupSetting?.value === 'true';
  
  if (!autoBackupEnabled) {

    return;
  }
  
  const frequencySetting = dbGet('SELECT value FROM settings WHERE key = ?', ['backup_frequency']);
  const frequency = frequencySetting?.value || 'Daily';
  
  let intervalMs;
  switch (frequency) {
    case 'Daily':
      intervalMs = 24 * 60 * 60 * 1000; // 24 hours
      break;
    case 'Weekly':
      intervalMs = 7 * 24 * 60 * 60 * 1000; // 7 days
      break;
    case 'Monthly':
      intervalMs = 30 * 24 * 60 * 60 * 1000; // 30 days
      break;
    default:
      intervalMs = 24 * 60 * 60 * 1000;
  }
  
  console.log(`✓ Automatic backups scheduled: ${frequency} (every ${intervalMs / 1000 / 60 / 60} hours)`);
  
  // Create initial backup
  createBackup();
  
  // Schedule recurring backups
  backupInterval = setInterval(() => {
    createBackup();
  }, intervalMs);
}

// Initialize automatic backups after database is ready
setTimeout(() => {
  if (dbReady) {
    scheduleAutomaticBackups();
    scheduleAutoDeleteOldFiles();
  }
}, 5000);

// Test endpoint for password validation
app.post('/api/test-password', (req, res) => {
  const password = String(req.body?.password || '');
  const validation = validateStrongPassword(password);
  res.json({ password, validation });
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`Database: ${dbPath}`);
});

