/**
 * Shared UI + data loader script for all app pages.
 */
(function () {
  'use strict';

  const PAGE = getPageName();
  const INSTANCE_KEY = 'sap_instance_id';
  const instanceId = getOrCreateInstanceId();

  function getPageName() {
    const p = window.location.pathname.replace(/^\//, '');
    return p || 'dashboard';
  }

  function getOrCreateInstanceId() {
    let id = sessionStorage.getItem(INSTANCE_KEY);
    if (!id) {
      id = 'inst_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem(INSTANCE_KEY, id);
    }
    return id;
  }

  function withInstance(url) {
    if (!url || typeof url !== 'string') return url;
    if (url.startsWith('http') || url.startsWith('mailto:') || url.startsWith('tel:')) return url;
    const hasQuery = url.includes('?');
    const sep = hasQuery ? '&' : '?';
    if (url.includes('instance=')) return url;
    return url + sep + 'instance=' + encodeURIComponent(instanceId);
  }

  function applyInstanceToLinks() {
    const links = document.querySelectorAll('a[href^="/"]');
    links.forEach(function (a) {
      const href = a.getAttribute('href');
      if (!href) return;
      a.setAttribute('href', withInstance(href));
    });
  }

  function normalizeRoleName(role) {
    const r = String(role || '').trim().toLowerCase();
    if (r === 'administrator' || r === 'admin') return 'Admin';
    if (r === 'manager') return 'Manager';
    return 'User';
  }

  function getAllowedRolesForCurrentUser() {
    const current = normalizeRoleName(window.currentUserRole || 'User');
    if (current === 'Admin') return ['Admin', 'Manager', 'User'];
    if (current === 'Manager') return ['Manager', 'User'];
    return ['User'];
  }

  function applyRoleOptions(selectEl) {
    if (!selectEl) return;
    const allowed = getAllowedRolesForCurrentUser();
    const options = Array.from(selectEl.options || []);
    options.forEach(function (opt) {
      opt.disabled = allowed.indexOf(opt.value) === -1;
      opt.hidden = allowed.indexOf(opt.value) === -1;
    });
    if (allowed.indexOf(selectEl.value) === -1) {
      selectEl.value = allowed[0];
    }
  }

  function log(eventType, details) {
    fetch('/api/log/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        eventType,
        page: PAGE,
        details: typeof details === 'string' ? details : (details || {}),
        username: window.currentUsername || null,
        userType: window.currentUserRole || null
      })
    }).catch(function () {});
  }

  function showToast(message, type) {
    type = type || 'success';
    var existing = document.getElementById('decoy-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'decoy-toast';
    toast.className = 'decoy-toast decoy-toast-' + type;
    toast.textContent = message;
    toast.style.cssText =
      'position:fixed;bottom:24px;right:24px;padding:14px 24px;border-radius:8px;background:#333;color:#fff;font-size:14px;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,0.2);animation:decoyFadeIn 0.3s ease;';
    document.head.insertAdjacentHTML(
      'beforeend',
      '<style>@keyframes decoyFadeIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}</style>'
    );
    document.body.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3000);
  }

  async function apiJson(url, options) {
    const opts = options ? { ...options } : {};
    opts.headers = { ...(opts.headers || {}), 'X-Instance-Id': instanceId };
    opts.credentials = 'include';
    const res = await fetch(url, opts);
    if (res.status === 401) {
      const data = await res.json().catch(function () { return null; });
      if (data && data.message && data.message.includes('Session expired')) {
        // Session timeout
        showToast('Your session has expired. Please log in again.', 'error');
        setTimeout(function() {
          window.location.href = withInstance('/?timeout=1');
        }, 2000);
      } else {
        window.location.href = withInstance('/');
      }
      return null;
    }
    const data = await res.json().catch(function () {
      return null;
    });
    return data;
  }

  // Expose shared helpers for inline page scripts
  window.apiJson = apiJson;
  window.showToast = showToast;
  window.log = log;
  window.withInstance = withInstance;

  function timeAgo(iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime();
    if (!isFinite(t)) return iso;
    const diff = Math.max(0, Date.now() - t);
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return sec + 's ago';
    const min = Math.floor(sec / 60);
    if (min < 60) return min + 'm ago';
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + 'h ago';
    const d = Math.floor(hr / 24);
    return d + 'd ago';
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = n;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return (i === 0 ? v : v.toFixed(1)) + ' ' + units[i];
  }

  function uptimeLabel(seconds) {
    const s = Number(seconds || 0);
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'm';
    const h = Math.floor(m / 60);
    if (h < 48) return h + 'h';
    const d = Math.floor(h / 24);
    return d + 'd';
  }

  // Header: user + logout + theme
  (async function initHeader() {
    const infoEl = document.getElementById('userInfo');
    const logoutBtn = document.getElementById('logoutBtn');
    const themeToggleBtn = document.getElementById('themeToggleBtn');

    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        log('logout_click', {});
        await apiJson('/api/logout', { method: 'POST' });
        window.location.href = withInstance('/');
      });
    }

    const me = await apiJson('/api/me');
    if (me && me.success && me.user) {
      window.currentUsername = me.user.username;
      window.currentUserRole = me.user.role;
      if (infoEl) {
        infoEl.textContent = 'Welcome, ' + me.user.username;
      }

      // Show Sessions menu for admins
      if (me.user.role === 'Administrator' || me.user.role === 'Admin') {
        const sessionsNavItem = document.getElementById('sessionsNavItem');
        if (sessionsNavItem) {
          sessionsNavItem.style.display = '';
        }

        // Show Decoy Logins menu for admins
        const decoyLoginsNavItem = document.getElementById('decoyLoginsNavItem');
        if (decoyLoginsNavItem) {
          decoyLoginsNavItem.style.display = '';
        }
      }
    }

    const isDarkTheme = localStorage.getItem('dark-theme') === 'true';
    if (isDarkTheme) {
      document.body.classList.add('dark-theme');
      if (themeToggleBtn) themeToggleBtn.textContent = '☀️';
    }

    const settings = await apiJson('/api/settings');
    if (settings && settings.success) {
      if (String(settings.settings.dark_theme) === 'true') {
        document.body.classList.add('dark-theme');
        localStorage.setItem('dark-theme', 'true');
        if (themeToggleBtn) themeToggleBtn.textContent = '☀️';
      } else if (!isDarkTheme) {
        document.body.classList.remove('dark-theme');
        localStorage.setItem('dark-theme', 'false');
        if (themeToggleBtn) themeToggleBtn.textContent = '🌙';
      }
      
      // Apply system name
      const systemName = settings.settings.system_name || 'SAP System Portal';
      const headerH1 = document.querySelector('.dashboard-header h1');
      if (headerH1) {
        headerH1.textContent = systemName;
      }
      
      // Apply language
      if (settings.settings.language) {
        localStorage.setItem('app-language', settings.settings.language);
      }
    }

    if (themeToggleBtn) {
      themeToggleBtn.addEventListener('click', function () {
        const isDark = document.body.classList.toggle('dark-theme');
        localStorage.setItem('dark-theme', isDark ? 'true' : 'false');
        themeToggleBtn.textContent = isDark ? '☀️' : '🌙';
        log('theme_toggle', { isDark });
      });
    }
  })();

  // Ensure internal navigation preserves instance
  applyInstanceToLinks();

  // Client-side session timeout handler
  (async function initSessionTimeout() {
    let timeoutTimer = null;
    let warningTimer = null;
    
    async function checkAndApplyTimeout() {
      try {
        const settings = await apiJson('/api/settings');
        if (!settings || !settings.success) return;
        
        const timeoutEnabled = String(settings.settings.session_timeout) === 'true';
        const timeoutMinutes = Number(settings.settings.session_timeout_minutes || 30);
        
        console.log('[DEBUG] Session timeout settings:', { enabled: timeoutEnabled, minutes: timeoutMinutes });
        
        // Always clear existing timers first
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (warningTimer) clearTimeout(warningTimer);
        
        if (!timeoutEnabled) {
          console.log('[DEBUG] Session timeout is disabled - no automatic logout');
          return;
        }
        
        const timeoutMs = timeoutMinutes * 60 * 1000;
        const warningMs = Math.max(timeoutMs - 30000, 1000); // Warning 30 seconds before logout
        
        // Show warning 30 seconds before logout
        warningTimer = setTimeout(function() {
          showToast('You will be logged out in 30 seconds. Session time limit reached.', 'error');
        }, warningMs);
        
        // Logout after timeout period
        timeoutTimer = setTimeout(async function() {
          showToast('Session expired. Maximum session time reached. Logging out...', 'error');
          await apiJson('/api/logout', { method: 'POST' });
          setTimeout(function() {
            window.location.href = withInstance('/?timeout=1');
          }, 1000);
        }, timeoutMs);
        
        console.log('[DEBUG] Session will expire in', timeoutMinutes, 'minutes from now');
      } catch (err) {
        console.error('Error setting up session timeout:', err);
      }
    }
    
    checkAndApplyTimeout();
    
    // Re-check timeout settings every 5 seconds to handle dynamic changes
    setInterval(checkAndApplyTimeout, 5000);
  })();

  // Dashboard actions: quick nav
  if (PAGE === 'dashboard') {
    document.addEventListener('click', function (e) {
      const btn = e.target.closest('.action-btn');
      if (!btn) return;
      const text = (btn.textContent || '').trim();
      if (text.includes('Add User')) window.location.href = withInstance('/users');
      else if (text.includes('New Document')) window.location.href = withInstance('/documents');
      else if (text.includes('Generate Report')) window.location.href = withInstance('/reports');
      else if (text.includes('Search')) window.location.href = withInstance('/search');
    });
  }

  // Dashboard data
  (async function loadDashboard() {
    if (PAGE !== 'dashboard') return;
    
    async function updateStats() {
      // Load stats
      const stats = await apiJson('/api/stats');
      if (stats && stats.success) {
        const s = stats.stats || {};
        const elAU = document.getElementById('statActiveUsers');
        const elDocs = document.getElementById('statDocuments');
        const elLogins = document.getElementById('statLogins24h');
        const elUp = document.getElementById('statUptime');
        const elDb = document.getElementById('statusDb');
        if (elAU) elAU.textContent = String(s.activeUsers ?? 0);
        if (elDocs) elDocs.textContent = String(s.documents ?? 0);
        if (elLogins) elLogins.textContent = String(s.logins24h ?? 0);
        if (elUp) elUp.textContent = uptimeLabel(s.uptimeSeconds);
        if (elDb) elDb.textContent = s.dbReady ? 'Connected' : 'Starting...';
      }
    }
    
    // Load stats immediately
    updateStats();
    
    // Refresh stats every 30 seconds
    setInterval(updateStats, 30000);

    // Load system status
    const systemStatus = await apiJson('/api/system/status');
    if (systemStatus && systemStatus.success && systemStatus.status) {
      const st = systemStatus.status;
      
      // Update status indicators
      document.getElementById('statusServer').textContent = st.server.status === 'online' ? 'Online' : 'Offline';
      document.getElementById('statusDb').textContent = st.database.status === 'connected' ? 'Connected' : 'Connecting...';
      document.getElementById('statusNetwork').textContent = st.network.status.charAt(0).toUpperCase() + st.network.status.slice(1);
      
      // Storage status
      const storagePercent = st.storage.percent;
      const storageText = `${storagePercent}% Used`;
      document.getElementById('statusStorage').textContent = storageText;
      
      // Set storage indicator color
      const storageIndicator = document.getElementById('storageIndicator');
      if (storageIndicator) {
        storageIndicator.className = 'status-indicator ' + 
          (storagePercent > 90 ? 'critical' : storagePercent > 75 ? 'warning' : 'online');
      }
      
      // Memory status
      const memPercent = st.memory.percent;
      const memText = `${memPercent}% (${st.memory.heapUsed}/${st.memory.heapTotal}MB)`;
      document.getElementById('statusMemory').textContent = memText;
      
      // Set memory indicator color
      const memIndicator = document.getElementById('memoryIndicator');
      if (memIndicator) {
        memIndicator.className = 'status-indicator ' + 
          (memPercent > 90 ? 'critical' : memPercent > 75 ? 'warning' : 'online');
      }
      
      // System health
      const healthScore = st.healthScore;
      const healthText = `${healthScore}% (${st.overall.charAt(0).toUpperCase() + st.overall.slice(1)})`;
      document.getElementById('statusHealth').textContent = healthText;
      
      // Set health indicator color
      const healthIndicator = document.getElementById('healthIndicator');
      if (healthIndicator) {
        healthIndicator.className = 'status-indicator ' + 
          (st.overall === 'healthy' ? 'online' : st.overall === 'warning' ? 'warning' : 'critical');
      }
      
      console.log('[Dashboard] System Status Updated:', st);
    }

    // Load recent activity
    const act = await apiJson('/api/activity/recent?limit=6');
    const list = document.getElementById('recentActivityList');
    if (list) {
      list.innerHTML = '';
      const rows = (act && act.activity) || [];
      if (!rows.length) {
        list.innerHTML = '<div class="activity-item"><span class="activity-text">No activity yet</span><span class="activity-time">—</span></div>';
      } else {
        rows.forEach(function (r) {
          const item = document.createElement('div');
          item.className = 'activity-item';
          const left = document.createElement('span');
          left.className = 'activity-text';
          left.textContent = (r.event_type || 'event') + (r.page ? ' • ' + r.page : '');
          const right = document.createElement('span');
          right.className = 'activity-time';
          right.textContent = timeAgo(r.timestamp);
          item.appendChild(left);
          item.appendChild(right);
          list.appendChild(item);
        });
      }
    }
    
    // Refresh system status every 30 seconds on dashboard
    if (PAGE === 'dashboard') {
      setInterval(async function() {
        const systemStatus = await apiJson('/api/system/status');
        if (systemStatus && systemStatus.success && systemStatus.status) {
          const st = systemStatus.status;
          
          // Update status indicators
          document.getElementById('statusServer').textContent = st.server.status === 'online' ? 'Online' : 'Offline';
          document.getElementById('statusDb').textContent = st.database.status === 'connected' ? 'Connected' : 'Connecting...';
          document.getElementById('statusNetwork').textContent = st.network.status.charAt(0).toUpperCase() + st.network.status.slice(1);
          
          // Storage status
          const storagePercent = st.storage.percent;
          const storageText = `${storagePercent}% Used`;
          document.getElementById('statusStorage').textContent = storageText;
          const storageIndicator = document.getElementById('storageIndicator');
          if (storageIndicator) {
            storageIndicator.className = 'status-indicator ' + 
              (storagePercent > 90 ? 'critical' : storagePercent > 75 ? 'warning' : 'online');
          }
          
          // Memory status
          const memPercent = st.memory.percent;
          const memText = `${memPercent}% (${st.memory.heapUsed}/${st.memory.heapTotal}MB)`;
          document.getElementById('statusMemory').textContent = memText;
          const memIndicator = document.getElementById('memoryIndicator');
          if (memIndicator) {
            memIndicator.className = 'status-indicator ' + 
              (memPercent > 90 ? 'critical' : memPercent > 75 ? 'warning' : 'online');
          }
          
          // System health
          const healthScore = st.healthScore;
          const healthText = `${healthScore}% (${st.overall.charAt(0).toUpperCase() + st.overall.slice(1)})`;
          document.getElementById('statusHealth').textContent = healthText;
          const healthIndicator = document.getElementById('healthIndicator');
          if (healthIndicator) {
            healthIndicator.className = 'status-indicator ' + 
              (st.overall === 'healthy' ? 'online' : st.overall === 'warning' ? 'warning' : 'critical');
          }
        }
      }, 30000); // Refresh every 30 seconds
    }
  })();

  // Users page
  (function usersPage() {
    if (PAGE !== 'users') return;
    const tbody = document.getElementById('usersTbody');
    const addBtn = document.getElementById('addUserBtn');
    const qInput = document.getElementById('userSearchInput');
    const prevBtn = document.getElementById('usersPrevBtn');
    const nextBtn = document.getElementById('usersNextBtn');
    const pageInfo = document.getElementById('usersPageInfo');

    let allUsers = [];
    let filtered = [];
    let page = 1;
    const pageSize = 8;

    function badge(status) {
      const s = String(status || 'Active');
      const cls = s.toLowerCase() === 'active' ? 'badge active' : 'badge inactive';
      return '<span class="' + cls + '">' + s + '</span>';
    }

    function render() {
      if (!tbody) return;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      page = Math.min(page, totalPages);
      const start = (page - 1) * pageSize;
      const slice = filtered.slice(start, start + pageSize);

      tbody.innerHTML = '';
      slice.forEach(function (u) {
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td>' +
          u.id +
          '</td>' +
          '<td>' +
          (u.username || '') +
          '</td>' +
          '<td>' +
          (u.email || '') +
          '</td>' +
          '<td>' +
          (u.role || '') +
          '</td>' +
          '<td>' +
          badge(u.status) +
          '</td>' +
          '<td>' +
          (u.last_login ? timeAgo(u.last_login) : '—') +
          '</td>' +
          '<td>' +
          '<button class="icon-btn" title="Edit" data-user-id="' +
          u.id +
          '" data-action="edit">✏️</button>' +
          '<button class="icon-btn" title="Delete" data-user-id="' +
          u.id +
          '" data-action="delete">🗑️</button>' +
          '</td>';
        tbody.appendChild(tr);
      });

      if (pageInfo) pageInfo.textContent = 'Page ' + page + ' of ' + totalPages;
      if (prevBtn) prevBtn.disabled = page <= 1;
      if (nextBtn) nextBtn.disabled = page >= totalPages;
    }

    function applyFilter() {
      const q = String(qInput && qInput.value ? qInput.value : '').trim().toLowerCase();
      if (!q) filtered = allUsers.slice();
      else {
        filtered = allUsers.filter(function (u) {
          return (
            String(u.username || '').toLowerCase().includes(q) ||
            String(u.email || '').toLowerCase().includes(q) ||
            String(u.role || '').toLowerCase().includes(q) ||
            String(u.status || '').toLowerCase().includes(q)
          );
        });
      }
      page = 1;
      render();
    }

    async function reload() {
      const data = await apiJson('/api/users');
      if (!data || !data.success) return;
      allUsers = data.users || [];
      applyFilter();
    }

    if (addBtn) {
      addBtn.addEventListener('click', async function () {
        const modal = document.getElementById('addUserModal');
        if (modal) {
          const roleSelect = document.getElementById('newRole');
          applyRoleOptions(roleSelect);

          // Fetch settings when opening modal
          const settings = await apiJson('/api/settings');
          const strongPasswordsValue = settings?.settings?.strong_passwords;
          window.currentStrongPasswordsEnabled = String(strongPasswordsValue) === 'true';
          
          console.log('[DEBUG] Modal opened - Strong passwords setting:', {
            raw: strongPasswordsValue,
            enabled: window.currentStrongPasswordsEnabled
          });
          
          modal.classList.add('active');
          // Reset password requirements display when opening modal
          const passwordInput = document.getElementById('newPassword');
          const requirementsContainer = document.getElementById('passwordRequirements');
          if (passwordInput) {
            passwordInput.value = '';
            passwordInput.focus();
          }
          if (requirementsContainer) {
            requirementsContainer.style.display = 'none';
          }
        }
      });
    }

    const addUserForm = document.getElementById('addUserForm');
    const addUserModal = document.getElementById('addUserModal');
    const closeAddUserModalBtn = document.getElementById('closeAddUserModal');
    const cancelAddUserModalBtn = document.getElementById('cancelAddUserModal');

    if (closeAddUserModalBtn) {
      closeAddUserModalBtn.addEventListener('click', function () {
        if (addUserModal) addUserModal.classList.remove('active');
      });
    }

    if (cancelAddUserModalBtn) {
      cancelAddUserModalBtn.addEventListener('click', function () {
        if (addUserModal) addUserModal.classList.remove('active');
      });
    }

    if (addUserForm) {
      addUserForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        const username = document.getElementById('newUsername').value.trim();
        const email = document.getElementById('newEmail').value.trim();
        const password = document.getElementById('newPassword').value.trim();
        const role = document.getElementById('newRole').value.trim();
        const status = document.getElementById('newStatus').value.trim();

        if (!username || !password) {
          showToast('Username and password are required', 'error');
          return;
        }

        const normalizedRole = normalizeRoleName(role);
        const allowedRoles = getAllowedRolesForCurrentUser();
        if (allowedRoles.indexOf(normalizedRole) === -1) {
          showToast('You are not allowed to assign that role.', 'error');
          return;
        }

        // Use the setting fetched when modal was opened
        const strongPasswordsEnabled = window.currentStrongPasswordsEnabled;
        
        console.log('[DEBUG] Form submission - Strong passwords enabled:', strongPasswordsEnabled);
        
        // Validate password if strong passwords is enabled
        if (strongPasswordsEnabled) {
          const validation = validatePassword(password);
          console.log('[DEBUG] Password validation result:', validation);
          if (!validation.valid) {
            showToast(validation.message, 'error');
            return;
          }
        }

        const res = await apiJson('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, email, role: normalizedRole, status, password })
        });

        if (res && res.success) {
          showToast('User created successfully.');
          addUserForm.reset();
          if (addUserModal) addUserModal.classList.remove('active');
          reload();
        } else {
          showToast((res && res.message) || 'Failed to create user', 'error');
        }
      });
    }

    // Password validation function
    function validatePassword(password) {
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
      // At least 1 special character
      if (!/[^a-zA-Z0-9]/.test(password)) {
        return { valid: false, message: 'Password must contain at least 1 special character (!@#$ etc)' };
      }
      return { valid: true };
    }

    // Real-time password requirement checker
    const passwordInput = document.getElementById('newPassword');
    if (passwordInput) {
      passwordInput.addEventListener('input', function () {
        const requirementsContainer = document.getElementById('passwordRequirements');
        const password = this.value;

        // Use the setting fetched when modal was opened
        const strongPasswordsEnabled = window.currentStrongPasswordsEnabled;
        
        console.log('[DEBUG] Password input - Strong passwords enabled:', strongPasswordsEnabled, 'Password length:', password.length);

        if (!strongPasswordsEnabled || !password) {
          if (requirementsContainer) {
            requirementsContainer.style.display = 'none';
          }
          return;
        }

        // Show requirements
        if (requirementsContainer) {
          requirementsContainer.style.display = 'block';
        }

        // Check each requirement
        const checks = {
          'req-length': password.length >= 8,
          'req-uppercase': /[A-Z]/.test(password),
          'req-lowercase': /[a-z]/.test(password),
          'req-number': /[0-9]/.test(password),
          'req-special': /[^a-zA-Z0-9]/.test(password)
        };

        for (const [id, isValid] of Object.entries(checks)) {
          const element = document.getElementById(id);
          if (element) {
            if (isValid) {
              element.style.color = '#4CAF50';
              element.textContent = '✓ ' + element.textContent.substring(2);
            } else {
              element.style.color = '#f44336';
              element.textContent = '✗ ' + element.textContent.substring(2);
            }
          }
        }
      });
    }

    if (addUserModal) {
      addUserModal.addEventListener('click', function (e) {
        if (e.target === addUserModal) {
          addUserModal.classList.remove('active');
        }
      });
    }

    if (qInput) {
      qInput.addEventListener('input', function () {
        applyFilter();
      });
    }

    if (prevBtn) prevBtn.addEventListener('click', function () { page--; render(); });
    if (nextBtn) nextBtn.addEventListener('click', function () { page++; render(); });

    document.addEventListener('click', async function (e) {
      const btn = e.target.closest('button[data-user-id][data-action]');
      if (!btn) return;
      const id = Number(btn.getAttribute('data-user-id'));
      const action = btn.getAttribute('data-action');
      if (!id || !action) return;
      const user = allUsers.find(function (u) { return Number(u.id) === id; });
      if (!user) return;

      if (action === 'delete') {
        if (!confirm('Delete user "' + user.username + '"?')) return;
        const res = await apiJson('/api/users/' + id, { method: 'DELETE' });
        if (res && res.success) {
          showToast('User deleted.');
          reload();
        } else {
          showToast((res && res.message) || 'Failed to delete user', 'error');
        }
      }

      if (action === 'edit') {
        const email = prompt('Email:', user.email || '') ?? null;
        if (email === null) return;
        const role = prompt('Role:', user.role || 'User') ?? null;
        if (role === null) return;
        const normalizedRole = normalizeRoleName(role);
        const allowedRoles = getAllowedRolesForCurrentUser();
        if (allowedRoles.indexOf(normalizedRole) === -1) {
          showToast('You are not allowed to assign that role.', 'error');
          return;
        }
        const status = prompt('Status (Active/Inactive):', user.status || 'Active') ?? null;
        if (status === null) return;
        const changePw = confirm('Change password for this user?');
        const password = changePw ? prompt('New password:') : null;

        const res = await apiJson('/api/users/' + id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, role: normalizedRole, status, password: password || undefined })
        });
        if (res && res.success) {
          showToast('User updated.');
          reload();
        } else {
          showToast((res && res.message) || 'Failed to update user', 'error');
        }
      }
    });

    reload();
  })();

  // Documents page
  (function documentsPage() {
    if (PAGE !== 'documents') return;
    const grid = document.getElementById('documentsGrid');
    const uploadBtn = document.getElementById('uploadDocBtn');
    const uploadInput = document.getElementById('uploadDocInput');
    const folderBtn = document.getElementById('newFolderBtn');
    const viewBtns = document.querySelectorAll('.view-btn');

    function iconFor(doc) {
      if (doc.mime_type === 'folder') return '📁';
      const name = String(doc.name || '').toLowerCase();
      if (name.endsWith('.pdf')) return '📄';
      if (name.endsWith('.xlsx') || name.endsWith('.xls')) return '📊';
      if (name.endsWith('.ppt') || name.endsWith('.pptx')) return '🖼️';
      if (name.endsWith('.doc') || name.endsWith('.docx')) return '📝';
      return '📄';
    }

    function metaFor(doc) {
      if (doc.mime_type === 'folder') return 'Folder';
      const t = doc.mime_type ? String(doc.mime_type) : 'File';
      return t + ' • ' + formatBytes(doc.size_bytes);
    }

    function render(docs) {
      if (!grid) return;
      grid.innerHTML = '';
      if (!docs.length) {
        grid.innerHTML =
          '<div class="section-card" style="grid-column:1/-1"><h3>No documents yet</h3><p class="breadcrumb">Upload a file to get started.</p></div>';
        return;
      }

      docs.forEach(function (d) {
        const card = document.createElement('div');
        card.className = 'document-card';
        card.innerHTML =
          '<div class="doc-icon">' +
          iconFor(d) +
          '</div>' +
          '<h4>' +
          (d.name || '') +
          '</h4>' +
          '<p class="doc-meta">' +
          metaFor(d) +
          '</p>' +
          '<p class="doc-date">Uploaded: ' +
          timeAgo(d.uploaded_at) +
          (d.folder ? ' • Folder: ' + d.folder : '') +
          '</p>' +
          '<div class="doc-actions">' +
          '<button class="icon-btn-small" title="View" data-doc-id="' +
          d.id +
          '" data-doc-action="view">👁️</button>' +
          '<button class="icon-btn-small" title="Download" data-doc-id="' +
          d.id +
          '" data-doc-action="download">⬇️</button>' +
          '<button class="icon-btn-small" title="Edit" data-doc-id="' +
          d.id +
          '" data-doc-action="edit">✏️</button>' +
          '<button class="icon-btn-small" title="Delete" data-doc-id="' +
          d.id +
          '" data-doc-action="delete">🗑️</button>' +
          '</div>';
        grid.appendChild(card);
      });
    }

    async function reload() {
      const data = await apiJson('/api/documents');
      if (!data || !data.success) return;
      render(data.documents || []);
    }

    if (uploadBtn && uploadInput) {
      uploadBtn.addEventListener('click', function () {
        uploadInput.value = '';
        uploadInput.click();
      });
      uploadInput.addEventListener('change', async function () {
        if (!uploadInput.files || !uploadInput.files[0]) return;
        const file = uploadInput.files[0];
        
        // Get max upload size and allowed file types from settings
        try {
          const settings = await apiJson('/api/settings');
          if (settings && settings.success && settings.settings) {
            // Check file size
            const maxSizeMB = Number(settings.settings.max_upload_size_mb || 10);
            const maxSizeBytes = maxSizeMB * 1024 * 1024;
            
            console.log(`[Storage] Max upload size: ${maxSizeMB}MB, File size: ${(file.size / (1024 * 1024)).toFixed(2)}MB`);
            
            if (file.size > maxSizeBytes) {
              showToast(
                `File size ${(file.size / (1024 * 1024)).toFixed(2)}MB exceeds maximum allowed size of ${maxSizeMB}MB`,
                'error'
              );
              return;
            }
            
            // Check file type
            const allowedTypesStr = settings.settings.allowed_file_types || 'pdf,doc,docx,xlsx,txt,jpg,png';
            const allowedTypes = allowedTypesStr.split(',').map(t => t.trim().toLowerCase()).filter(t => t);
            
            if (allowedTypes.length > 0) {
              const fileExt = file.name.split('.').pop().toLowerCase();
              if (!allowedTypes.includes(fileExt)) {
                showToast(
                  `File type '.${fileExt}' is not allowed. Allowed types: ${allowedTypesStr}`,
                  'error'
                );
                return;
              }
              console.log(`[FileType] "${file.name}" has allowed extension: .${fileExt}`);
            }
          }
        } catch (err) {
          console.error('Error checking upload settings:', err);
        }
        
        const folder = prompt('Folder (optional):', '') || '';
        const fd = new FormData();
        fd.append('file', file);
        fd.append('folder', folder);
        const res = await apiJson('/api/documents/upload', { method: 'POST', body: fd });
        if (res && res.success) {
          showToast('Uploaded: ' + file.name);
          reload();
        } else {
          showToast((res && res.message) || 'Upload failed', 'error');
        }
      });
    }

    if (folderBtn) {
      folderBtn.addEventListener('click', async function () {
        const name = prompt('New folder name:');
        if (!name) return;
        const folder = prompt('Parent folder (optional):', '') || '';
        const res = await apiJson('/api/documents/folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, folder })
        });
        if (res && res.success) {
          showToast('Folder created.');
          reload();
        } else {
          showToast((res && res.message) || 'Failed to create folder', 'error');
        }
      });
    }

    // View toggle (grid/list)
    if (viewBtns && viewBtns.length) {
      viewBtns.forEach(function (b) {
        b.addEventListener('click', function () {
          viewBtns.forEach(function (x) { x.classList.remove('active'); });
          b.classList.add('active');
          if (grid) {
            if (b.getAttribute('title') === 'List View') grid.classList.add('list-view');
            else grid.classList.remove('list-view');
          }
          showToast(b.getAttribute('title') === 'List View' ? 'Switched to list view.' : 'Switched to grid view.');
        });
      });
    }

    document.addEventListener('click', async function (e) {
      const btn = e.target.closest('button[data-doc-id][data-doc-action]');
      if (!btn) return;
      const id = Number(btn.getAttribute('data-doc-id'));
      const action = btn.getAttribute('data-doc-action');
      if (!id || !action) return;

      if (action === 'download') {
        try {
          const response = await fetch(withInstance('/api/documents/' + id + '/download'), {
            method: 'GET',
            credentials: 'include'
          });
          if (!response.ok) {
            if (response.status === 401) {
              showToast('Session expired. Please log in again.', 'error');
              window.location.href = '/';
              return;
            }
            showToast('Download failed: ' + response.statusText, 'error');
            return;
          }
          const blob = await response.blob();
          const contentDisposition = response.headers.get('content-disposition') || '';
          let filename = 'document';
          const filenameMatch = contentDisposition.match(/filename\*?=(?:"([^"]*)"|([^;\r\n]*))/);
          if (filenameMatch) {
            filename = filenameMatch[1] || filenameMatch[2];
            filename = decodeURIComponent(filename);
          }
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          window.URL.revokeObjectURL(url);
          document.body.removeChild(a);
          showToast('Document downloaded successfully.');
        } catch (err) {
          console.error('Download error:', err);
          showToast('Download error: ' + err.message, 'error');
        }
        return;
      }
      if (action === 'view') {
        // Fetch and open document in new tab
        try {
          const response = await fetch(withInstance('/api/documents/' + id + '/view'), {
            method: 'GET',
            credentials: 'include'
          });
          if (!response.ok) {
            if (response.status === 401) {
              showToast('Session expired. Please log in again.', 'error');
              window.location.href = '/';
              return;
            }
            if (response.status === 404) {
              showToast('Document not found or file is missing.', 'error');
              return;
            }
            showToast('Cannot view document: ' + response.statusText, 'error');
            return;
          }
          const blob = await response.blob();
          const url = window.URL.createObjectURL(blob);
          const newWindow = window.open(url, '_blank');
          if (!newWindow) {
            showToast('Please allow popups to view documents.', 'error');
          }
          // Clean up after a delay to allow the browser to load the blob
          setTimeout(function() {
            window.URL.revokeObjectURL(url);
          }, 1000);
        } catch (err) {
          console.error('View error:', err);
          showToast('Error viewing document: ' + err.message, 'error');
        }
        return;
      }
      if (action === 'edit') {
        const newName = prompt('Rename to:');
        if (!newName) return;
        const res = await apiJson('/api/documents/' + id, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newName })
        });
        if (res && res.success) {
          showToast('Document updated.');
          reload();
        } else {
          showToast((res && res.message) || 'Update failed', 'error');
        }
      }
      if (action === 'delete') {
        const list = await apiJson('/api/documents');
        const doc = list && list.documents ? list.documents.find(function (d) { return Number(d.id) === id; }) : null;
        if (!doc) return;
        if (!confirm('Delete document "' + doc.name + '"? This cannot be undone.')) return;
        const res = await apiJson('/api/documents/' + id, { 
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' }
        });
        console.log('Delete response:', res);
        if (res && res.success) {
          showToast('Document deleted.');
          reload();
        } else {
          showToast((res && res.message) || 'Delete failed', 'error');
        }
      }
    });

    reload();
  })();

  // Settings page
  (function settingsPage() {
    if (PAGE !== 'settings') return;
    const saveBtn = document.getElementById('saveSettingsBtn');
    const resetBtn = document.getElementById('resetSettingsBtn');

    function setField(name, value) {
      const el = document.querySelector('[name="' + name + '"]');
      if (!el) return;
      if (el.type === 'checkbox') el.checked = String(value) === 'true';
      else el.value = String(value);
    }

    function applyTheme(isDarkTheme) {
      if (isDarkTheme) {
        document.body.classList.add('dark-theme');
      } else {
        document.body.classList.remove('dark-theme');
      }
    }

    async function load() {
      const data = await apiJson('/api/settings');
      if (!data || !data.success) return;
      const s = data.settings || {};
      Object.keys(s).forEach(function (k) {
        setField(k, s[k]);
      });
      applyTheme(String(s.dark_theme) === 'true');
    }

    function collect() {
      const payload = {};
      document.querySelectorAll('.settings-section .setting-input, .settings-section input[type="checkbox"][name]').forEach(function (el) {
        if (!el.name) return;
        payload[el.name] = el.type === 'checkbox' ? String(!!el.checked) : String(el.value);
      });
      return payload;
    }

    const darkThemeCheckbox = document.querySelector('[name="dark_theme"]');
    if (darkThemeCheckbox) {
      darkThemeCheckbox.addEventListener('change', function () {
        applyTheme(this.checked);
        localStorage.setItem('dark-theme', this.checked ? 'true' : 'false');
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', async function () {
        const payload = collect();
        const res = await apiJson('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res && res.success) {
          applyTheme(String(payload.dark_theme) === 'true');
          localStorage.setItem('dark-theme', String(payload.dark_theme) === 'true' ? 'true' : 'false');
          showToast('Settings saved.');
        }
        else showToast((res && res.message) || 'Save failed', 'error');
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', async function () {
        if (!confirm('Reset settings to default?')) return;
        const res = await apiJson('/api/settings/reset', { method: 'POST' });
        if (res && res.success) {
          const s = res.settings || {};
          Object.keys(s).forEach(function (k) { setField(k, s[k]); });
          applyTheme(String(s.dark_theme) === 'true');
          showToast('Settings reset.');
        } else {
          showToast((res && res.message) || 'Reset failed', 'error');
        }
      });
    }

    load();
  })();

  // Reports page
  (function reportsPage() {
    if (PAGE !== 'reports') return;
    const genBtn = document.getElementById('generateReportBtn');

    async function load() {
      const stats = await apiJson('/api/stats');
      const summary = await apiJson('/api/reports/summary');
      const s = (stats && stats.stats) || {};
      const r = (summary && summary.summary) || {};

      const setText = function (id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
      };

      setText('rptEvents24h', r.events24h ?? 0);
      setText('rptActiveUsers', s.activeUsers ?? 0);
      setText('rptTotalLogins', r.totalLogins ?? 0);
      setText('rptFailedLogins', r.failedLogins ?? 0);
      setText('rptDocuments', r.documents ?? 0);
      setText('rptUploadedDocs', r.documents ?? 0);
      setText('rptUploads24h', r.uploads24h ?? 0);
      const storageEl = document.getElementById('rptStorage');
      if (storageEl) storageEl.textContent = formatBytes(r.storageBytes);
      const upEl = document.getElementById('rptUptime');
      if (upEl) upEl.textContent = uptimeLabel(r.uptimeSeconds);
      const dbEl = document.getElementById('rptDb');
      if (dbEl) dbEl.textContent = s.dbReady ? 'OK' : 'Starting...';
    }

    if (genBtn) {
      genBtn.addEventListener('click', function () {
        showToast('Reports are generated live from current data.');
      });
    }

    document.addEventListener('click', function (e) {
      const viewBtn = e.target.closest('button[data-report-view]');
      if (viewBtn) {
        const type = viewBtn.getAttribute('data-report-view');
        window.location.href = withInstance('/report?type=' + encodeURIComponent(type));
        return;
      }
    });

    load();
  })();

  // Search page
  (function searchPage() {
    if (PAGE !== 'search') return;
    const input = document.getElementById('searchInput');
    const btn = document.getElementById('searchBtn');
    const usersT = document.getElementById('searchUsersTbody');
    const docsT = document.getElementById('searchDocumentsTbody');
    const actList = document.getElementById('searchActivityList');

    function renderUsers(users) {
      if (!usersT) return;
      usersT.innerHTML = '';
      (users || []).forEach(function (u) {
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td>' +
          u.id +
          '</td><td>' +
          (u.username || '') +
          '</td><td>' +
          (u.email || '') +
          '</td><td>' +
          (u.role || '') +
          '</td><td>' +
          (u.status || '') +
          '</td>';
        usersT.appendChild(tr);
      });
    }

    function renderDocs(docs) {
      if (!docsT) return;
      docsT.innerHTML = '';
      (docs || []).forEach(function (d) {
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td>' +
          d.id +
          '</td><td>' +
          (d.name || '') +
          '</td><td>' +
          (d.folder || '') +
          '</td><td>' +
          (d.mime_type || '') +
          '</td><td>' +
          formatBytes(d.size_bytes) +
          '</td>';
        docsT.appendChild(tr);
      });
    }

    function renderActivity(rows) {
      if (!actList) return;
      actList.innerHTML = '';
      (rows || []).forEach(function (r) {
        const item = document.createElement('div');
        item.className = 'activity-item';
        const left = document.createElement('span');
        left.className = 'activity-text';
        left.textContent = (r.event_type || 'event') + (r.page ? ' • ' + r.page : '');
        const right = document.createElement('span');
        right.className = 'activity-time';
        right.textContent = timeAgo(r.timestamp);
        item.appendChild(left);
        item.appendChild(right);
        actList.appendChild(item);
      });
    }

    async function runSearch() {
      const q = String(input && input.value ? input.value : '').trim();
      if (!q) {
        renderUsers([]);
        renderDocs([]);
        renderActivity([]);
        return;
      }
      log('search', { q });
      const data = await apiJson('/api/search?q=' + encodeURIComponent(q));
      if (!data || !data.success) return;
      renderUsers(data.users);
      renderDocs(data.documents);
      renderActivity(data.activity);
      showToast('Search complete.');
    }

    if (btn) btn.addEventListener('click', runSearch);
    if (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') runSearch();
      });
    }
  })();

  // Report detail page
  (function reportPage() {
    if (PAGE !== 'report') return;
    const titleEl = document.getElementById('reportTitle');
    const headRow = document.getElementById('reportHeadRow');
    const body = document.getElementById('reportBody');
    const exportLink = document.getElementById('exportReportLink');
    const backBtn = document.getElementById('backToReportsBtn');

    const params = new URLSearchParams(window.location.search);
    const type = String(params.get('type') || 'user-activity');

    const titles = {
      'user-activity': 'User Activity Report',
      'auth-events': 'Authentication Events',
      documents: 'Document Usage'
    };
    if (titleEl) titleEl.textContent = titles[type] || 'Report';

    if (exportLink) exportLink.href = '/reports';

    if (backBtn) backBtn.addEventListener('click', function () { window.location.href = withInstance('/reports'); });

    (async function load() {
      const data = await apiJson('/api/reports/detail?type=' + encodeURIComponent(type) + '&limit=50');
      if (!data || !data.success) {
        showToast((data && data.message) || 'Failed to load report', 'error');
        return;
      }
      const rows = data.rows || [];
      if (!headRow || !body) return;
      headRow.innerHTML = '';
      body.innerHTML = '';
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="6">No data</td></tr>';
        return;
      }
      const keys = Object.keys(rows[0]);
      keys.forEach(function (k) {
        const th = document.createElement('th');
        th.textContent = k;
        headRow.appendChild(th);
      });
      rows.forEach(function (r) {
        const tr = document.createElement('tr');
        tr.innerHTML = keys.map(function (k) {
          let v = r[k];
          if (k.toLowerCase().includes('time') || k === 'timestamp') v = timeAgo(v) + ' (' + v + ')';
          if (k === 'size_bytes') v = formatBytes(v);
          return '<td>' + (v == null ? '' : String(v)) + '</td>';
        }).join('');
        body.appendChild(tr);
      });
    })();
  })();
})();
