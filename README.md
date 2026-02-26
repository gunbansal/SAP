# SAP Enterprise Portal

A comprehensive web-based enterprise management system with Docker containerization, advanced logging, and honeypot security features. Built with Node.js, Express.js, and SQLite.

## 🚀 Quick Start (Docker)

```bash
# 1. Start the application with Docker
docker-compose up -d --build

# 2. Open browser
# http://localhost:3500

# 3. Login with default credentials
# Username: admin
# Password: admin

# 4. View logs (synced to host in real-time)
# ./logs/auth.log      - Authentication attempts with passwords
# ./logs/activity.log  - User activities 
# ./logs/decoy.log     - Honeypot/decoy login captures
```

## 🐳 Docker Commands

```bash
# Start containers
docker-compose up -d

# View logs
docker logs sap-backend

# Stop containers
docker-compose down

# Rebuild after code changes
docker-compose up -d --build

# Access container shell
docker exec -it sap-backend sh
```

---

## 📋 Documentation Files

This project includes comprehensive documentation:

| File | Purpose |
|------|---------|
| **DOCUMENTATION.md** | Complete system documentation with architecture, features, setup, and troubleshooting |
| **FEATURES.md** | Detailed feature documentation with code flow and implementation details |
| **API.md** | Full API reference with all endpoints, parameters, and examples |
| **QUICKSTART.md** | 5-minute setup guide with common tasks and keyboard shortcuts |
| **SETTINGS_GUIDE.md** | Comprehensive guide to all 22 configurable settings |
| **SETTINGS_QUICKSTART.md** | Quick reference for common settings tasks |
| **SETTINGS_IMPLEMENTATION.md** | Technical implementation details for settings system |
| **README.md** | This file - Project overview |

### Where to Start?
- **New to the system?** Start with `QUICKSTART.md`
- **Want detailed feature info?** Read `FEATURES.md`
- **Building API integration?** Check `API.md`
- **Need complete reference?** See `DOCUMENTATION.md`
- **Configuring the system?** Read `SETTINGS_QUICKSTART.md`
- **Need detailed settings info?** See `SETTINGS_GUIDE.md`

---

## ✨ Key Features

### �️ Honeypot/Decoy System
- **Fake Sessions**: After 2 failed login attempts, attackers receive fake credentials
- **Decoy Logging**: All honeypot activities logged with actual passwords attempted
- **Attacker Tracking**: Captures IP, device, session ID, and every action taken
- **Admin Protection**: Admin and Manager roles never get fake sessions
- **Database Tracking**: `decoy_credentials` and `decoy_audit` tables for forensic analysis

### 📝 Advanced Logging System
- **auth.log**: All authentication attempts with usernames, passwords, IP addresses, device info
- **activity.log**: User activities with timestamps, pages viewed, password status
- **decoy.log**: Honeypot captures with actual password attempts and full session tracking
- **JSON Format**: Structured logs for easy parsing and analysis
- **Real-time Sync**: Logs sync from container to host `./logs/` folder
- **Database Backup**: All logs also stored in SQLite for querying

### �👥 User Management
- Create, edit, delete users
- Role-based access control (Admin/Manager/User)
- Password hashing with bcryptjs
- User activity tracking
- Custom add user modal

### 📁 Document Management
- Upload documents of any type
- Organize by folders
- Download files
- Delete documents
- File metadata tracking
- Automatic activity logging

### 📊 Reports & Analytics
- User Activity Report
- Authentication Events
- Document Upload Log (with total count and 24h uploads)
- Document Usage Statistics
- System Performance Monitoring
- CSV export functionality

### ⚙️ Settings & Configuration
- **22 Configurable Options** across 6 categories
- System name and language
- Timezone configuration
- Security settings (2FA, password strength, session timeout)
- Backup configuration (frequency, location, auto-backup)
- Storage settings (max upload size, file type whitelist, auto-delete)
- Audit & logging configuration (retention, API logs, file operations)
- Reset to defaults capability
- Real-time database persistence

### 🔍 Global Search
- Search across users, documents, and activities
- Real-time filtering
- Partial word matching

### 🔐 Security & Audit
- Session-based authentication
- Password logging for security analysis  
- Honeypot system to trap attackers
- Activity logging for all operations
- Login attempt tracking with password capture
- IP address and user agent recording
- Password encryption with bcryptjs
- Decoy credentials for forensic analysis

---

## 🏗️ Architecture

### Deployment
- **Docker**: Containerized Node.js application
- **Port**: 3500 (mapped from container)
- **Volumes**: Logs, uploads, and backups persist on host
- **Database**: SQLite with automatic disk persistence
- **Network**: Custom Docker network (sap-network)

### Frontend
- **HTML5**: Semantic markup
- **CSS3**: Responsive design with animations
- **JavaScript**: No dependencies required

### Backend
- **Node.js 18**: Runtime environment
- **Express.js**: Web framework
- **SQLite (sql.js)**: In-memory database with disk persistence
- **Multer**: File upload handling
- **bcryptjs**: Password hashing
- **Express-session**: Session management
- **Docker**: Containerization for consistent deployment

### Database
- **Tables**: users, documents, activity_log, auth_events, settings, decoy_credentials, decoy_audit
- **Storage**: SQLite file at `/app/logs/app.sqlite3`
- **Auto-persistence**: Automatically saves to disk every 5 seconds
- **Indexed queries**: Fast lookups on common fields
- **Backup support**: Automatic daily backups at `/app/backups/`

### Logging
- **auth.log**: JSON-formatted authentication logs with passwords
- **activity.log**: JSON-formatted user activity logs
- **decoy.log**: JSON-formatted honeypot/decoy session logs
- **Location**: `/app/logs/` in container, synced to `./logs/` on host

---

## 📁 Project Structure

```
sap/
├── server.js                          # Main backend (2300+ lines)
├── package.json                       # Dependencies
├── Dockerfile                         # Docker image definition
├── docker-compose.yml                 # Docker orchestration
├── .dockerignore                      # Docker build exclusions
├── .gitignore                         # Git exclusions
├── .env                              # Environment variables
├── README.md                         # This file
├── public/
│   ├── index.html                    # Login page
│   ├── dashboard.html                # Dashboard page
│   ├── users.html                    # User management page
│   ├── documents.html                # Document management page
│   ├── reports.html                  # Reports page
│   ├── settings.html                 # Settings page
│   ├── search.html                   # Search page
│   ├── sessions.html                 # Session management
│   ├── decoy-logins.html            # Decoy/honeypot review page
│   ├── dashboard.js                  # Frontend logic
│   ├── dashboard.css                 # Styling
│   └── styles.css                    # Additional styles
├── uploads/                          # Document storage (Docker volume)
├── backups/                          # Database backups (Docker volume)
└── logs/                            # Logging directory (Docker volume)
    ├── auth.log                      # Authentication logs (JSON)
    ├── activity.log                  # Activity logs (JSON)
    ├── decoy.log                     # Honeypot logs (JSON)
    ├── app.sqlite3                   # Main database
    └── logs.sqlite3                  # Legacy log database
```

---

## 🔧 Technology Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | HTML5, CSS3, Vanilla JavaScript |
| **Backend** | Node.js 18, Express.js |
| **Database** | SQLite (sql.js) |
| **Security** | bcryptjs, Express-session |
| **File Upload** | Multer |
| **Container** | Docker, Docker Compose |
| **Port** | 3500 (configurable) |
| **Logging** | JSON file-based logging |

---

## 📋 System Requirements

### For Docker Deployment (Recommended)
- Docker Desktop or Docker Engine
- Docker Compose
- 2 GB RAM
- 1 GB disk space
- Windows, macOS, or Linux

### For Local Development
- Node.js v18 LTS
- npm v9+
- 2 GB RAM
- 1 GB disk space

### Browser Support
- Chrome 90+
- Firefox 88+
- Safari 14+
- Edge 90+

---

## 🚦 Getting Started

### Docker Deployment (Recommended)
```bash
# 1. Navigate to project directory
cd path/to/sap

# 2. Start with Docker Compose
docker-compose up -d --build

# 3. Verify container is running
docker ps

# 4. View server logs
docker logs sap-backend

# Server output:
# 🚀 Server running on port 3500
# Database: /app/logs/app.sqlite3
# ✓ Automatic backups scheduled: Daily (every 24 hours)
```

### Local Development
```bash
# 1. Navigate to project directory
cd path/to/sap

# 2. Install dependencies
npm install

# 3. Start the server
npm start

# Server runs on http://localhost:3500
```

### First Login
```
URL: http://localhost:3500
Username: admin
Password: admin

⚠️ Change admin password immediately after first login!
```

---

## 📖 Usage Examples

### Add a User
1. Go to Users page
2. Click "➕ Add New User"
3. Fill form and submit
4. User appears in list

### Upload a Document
1. Go to Documents page
2. Click "📤 Upload Document"
3. Select file and upload
4. Document appears in grid

### Generate Report
1. Go to Reports page
2. Click "View" on report card
3. See report details
4. Click "Export" for CSV

### Search the System
1. Go to Search page
2. Enter search term
3. View results (users, documents, activity)
4. Click result for details

---

## 🔌 API Overview

### Authentication
```
POST /api/login           - Login (triggers honeypot after 2 failures)
POST /api/logout          - Logout user
```

### Users
```
GET /api/users            - List users
POST /api/users           - Create user
PUT /api/users/:id        - Update user
DELETE /api/users/:id     - Delete user
```

### Documents
```
GET /api/documents        - List documents
POST /api/documents/upload - Upload file
DELETE /api/documents/:id - Delete document
GET /api/documents/:id/download - Download file
```

### Sessions
```
GET /api/sessions         - List active sessions
DELETE /api/sessions/:id  - Force logout session
```

### Honeypot/Decoy
```
GET /api/decoy-credentials - List captured decoy login attempts
GET /api/decoy-audit       - List all decoy session activities
```

### Reports
```
GET /api/reports/summary  - Summary stats
GET /api/reports/detail   - Detailed report
GET /api/reports/export   - Export CSV
```

### Others
```
GET /api/settings         - Get settings
POST /api/settings        - Save settings
GET /api/search?q=term    - Global search
```

**Full API Reference**: See `API.md`

---

## 🔐 Security Features

✅ **Authentication**
- Secure login with hashed passwords (bcrypt)
- Server-side session management
- Auto-logout on browser close
- Failed attempt tracking per IP/username

✅ **Honeypot/Decoy System**
- Fake sessions after 2 failed login attempts
- Attacker tracking with full session logging
- Password capture for forensic analysis
- Admin/Manager accounts protected from fake sessions
- Real-time decoy activity monitoring

✅ **Authorization**
- Role-based access control (Admin/Manager/User)
- Protected API endpoints
- User context validation
- Session-based permissions

✅ **Enhanced Logging**
- **auth.log**: All logins with passwords, IP, device, timestamp
- **activity.log**: Every user action with context
- **decoy.log**: Honeypot captures with password attempts
- JSON format for easy parsing
- Real-time file sync from container to host

✅ **Data Protection**
- SQL injection prevention
- XSS protection
- Input validation
- Activity audit trail
- Encrypted password storage

✅ **Audit Logging**
- All operations logged with full context
- IP address tracking
- User agent recording
- Searchable activity logs in database
- Password attempt tracking

---

## 📊 Database Schema

### Users Table
```sql
id, username, email, password_hash, role, status, last_login, created_at
```

### Documents Table
```sql
id, name, mime_type, size_bytes, stored_path, uploaded_by, uploaded_at, folder
```

### Activity Log Table
```sql
id, timestamp, event_type, page, details, ip, user_agent, username, role, session_id, is_decoy
```

### Auth Events Table
```sql
id, timestamp, username, success, ip, user_agent
```

### Decoy Credentials Table (Honeypot)
```sql
id, timestamp, username, password_attempt, ip, user_agent, session_id
```

### Decoy Audit Table (Honeypot)
```sql
id, timestamp, session_id, user_id, username, event_type, page, details, ip, user_agent
```

### Settings Table
```sql
key, value
```

**Details**: See `DOCUMENTATION.md` - Database Schema section

---

## 🎨 Theme & Styling

### Color Scheme
- **Primary Blue**: #0070F2
- **Dark Blue**: #0051D5
- **Light Gray**: #f5f5f5
- **Text**: #333 (dark), #666 (muted)

### Design Elements
- Clean, professional interface
- Responsive layout
- Smooth animations
- Custom modal dialogs
- Status badges
- File type icons

### CSS Architecture
- Single stylesheet (900+ lines)
- Mobile-responsive design
- Accessibility considerations
- Performance optimized

---

## 🚀 Performance

### Optimization
- In-memory database for fast queries
- Indexed database fields
- Pagination for large lists
- Single-page navigation
- CSS animations use GPU
- Lazy loading of content

### Scalability
- Modular code structure
- Efficient SQL queries
- Session pooling
- Static file caching
- Compression support

---

## 🐛 Troubleshooting

### Docker Issues
```bash
# Container won't start
docker-compose down
docker-compose up -d --build

# Check container logs
docker logs sap-backend

# Access container shell
docker exec -it sap-backend sh

# Check if port 3500 is in use
docker ps
netstat -ano | findstr :3500  # Windows
lsof -i :3500                  # Mac/Linux
```

### Server Won't Start (Local)
```bash
# Check if port 3500 is in use
PORT=3501 npm start

# Or kill process on port 3000
# See QUICKSTART.md for details
```

### Login Issues
```
Default: admin / admin
If forgotten: Delete logs/app.sqlite3 and restart container
```

### Viewing Logs
```bash
# View live authentication attempts
Get-Content ./logs/auth.log -Wait  # Windows PowerShell
tail -f ./logs/auth.log            # Mac/Linux

# View activity log
Get-Content ./logs/activity.log -Wait
tail -f ./logs/activity.log

# View honeypot captures
Get-Content ./logs/decoy.log -Wait
tail -f ./logs/decoy.log

# Parse JSON logs (Windows PowerShell)
Get-Content ./logs/auth.log | ConvertFrom-Json | Format-List
```

### Upload Fails
- Check uploads/ folder exists
- Verify file size
- Check disk space
- Review browser console (F12)

### Modal Not Showing
- Hard refresh (Ctrl+Shift+R)
- Check browser console
- Enable JavaScript
- Try different browser

**More solutions**: See `DOCUMENTATION.md` - Troubleshooting

---

## 📈 Features by Page

### Dashboard
- System stats (live)
- Recent activities
- User count
- Document count
- System uptime

### Users
- User list (paginated)
- Add/edit/delete users
- Search users
- Filter by role/status
- View last login

### Documents
- Document grid/list
- Upload documents
- Create folders
- Download files
- Delete documents

### Reports
- User Activity
- Auth Events
- Document Uploads
- Document Usage
- System Performance
- CSV export

### Sessions
- Active session monitoring
- Session details (IP, device, browser)
- Fake session identification
- Force logout capability

### Decoy Logins (Honeypot)
- View captured fake login attempts
- See actual passwords attempted by attackers
- Track attacker IP addresses and devices
- Review full session activity of honeypot users
- Export decoy data for analysis

### Settings
- System configuration
- Security options
- Backup settings
- Language/timezone
- Reset to defaults

### Search
- Global search
- Search users
- Search documents
- Search activities
- Filter results

---

## 📝 Default Settings

```javascript
System Name: "SAP Enterprise Portal"
Language: "English"
Timezone: "UTC+0 (GMT)"
Two-Factor Auth: Disabled
Strong Passwords: Enabled
Session Timeout: Disabled
Backup Frequency: "Daily"
Automatic Backups: Enabled
```

---

## 🔄 Maintenance

### Regular Tasks
- Monitor disk space
- Review activity logs
- Backup database
- Update dependencies
- Check security updates

### Backup Strategy
- Database auto-saves
- Manual backups available
- Document file storage
- Activity log retention

---

## 📞 Support

### Documentation
- `DOCUMENTATION.md` - Complete guide
- `FEATURES.md` - Feature details
- `API.md` - API reference
- `QUICKSTART.md` - Quick start

### Debugging
1. Check browser console (F12)
2. Review server logs
3. Check database integrity
4. Verify file permissions
5. Test with different browser

---

## 📄 License

This project is provided as-is for educational and development purposes.

---

## 🎓 Learning Resources

### For Developers
- Review `server.js` for backend logic
- Check `dashboard.js` for frontend logic
- See `API.md` for endpoint details
- Study database schema

### For Administrators
- Read `DOCUMENTATION.md` for setup
- Check `FEATURES.md` for capabilities
- See `QUICKSTART.md` for operations
- Review security sections

---

## 🔗 File Navigation

```
START HERE:
├─ New User? → QUICKSTART.md
├─ Feature Details? → FEATURES.md
├─ API Integration? → API.md
├─ Complete Guide? → DOCUMENTATION.md
└─ Code Review? → server.js, dashboard.js, dashboard.css
```

---

## ✅ Checklist for First Run

- [ ] Install Docker and Docker Compose
- [ ] Clone/extract project
- [ ] Run `docker-compose up -d --build`
- [ ] Open http://localhost:3500
- [ ] Login with admin/admin
- [ ] Change admin password
- [ ] Create test user
- [ ] Upload test document
- [ ] View reports
- [ ] Check sessions page
- [ ] Review decoy logins (if any)
- [ ] Test search function
- [ ] Verify logs in ./logs/ folder

---

## 🎯 Next Steps

After successful setup:

1. **Change Admin Password** - For security (critical!)
2. **Review Mounting Points** - Check ./logs/, ./uploads/, ./backups/ folders
3. **Create Additional Users** - Add team members
4. **Configure Settings** - Customize system name, timezone
5. **Upload Sample Documents** - Test file management
6. **Generate Reports** - Verify analytics working
7. **Review Log Files** - Check auth.log, activity.log, decoy.log
8. **Test Honeypot** - Try failed login attempts to trigger decoy system
9. **Monitor Dashboard** - Regular health checks
10. **Setup Backups** - Database backups created automatically at ./backups/

---

## 📊 Log File Formats

### auth.log
```json
{
  "timestamp": "2026-02-24T10:25:20.785Z",
  "username": "testuser",
  "user_type": "User",
  "ip": "172.19.0.1",
  "device": "Desktop",
  "password_status": "wrong",
  "password_attempt": "mypassword123",
  "login_result": "failed"
}
```

### activity.log
```json
{
  "timestamp": "2026-02-24T10:25:20.881Z",
  "username": "testuser",
  "user_type": "User",
  "ip": "172.19.0.1",
  "device": "Desktop",
  "page_viewed": "auth",
  "password_status": "wrong",
  "event_type": "login_failed"
}
```

### decoy.log
```json
{
  "timestamp": "2026-02-24T10:25:26.458Z",
  "username": "testuser",
  "session_id": "VOCuUrby1ejQCZkUXoLWCkCOQTcTChY_",
  "user_id": null,
  "event_type": "decoy_login",
  "page": "login",
  "ip": "172.19.0.1",
  "device": "Desktop",
  "password_attempt": "wrongpassword2"
}
```

---

## ⚠️ Security Considerations

**Password Logging**: This system logs actual passwords for security analysis and honeypot monitoring. This is intentional for:
- Forensic analysis of attack patterns
- Understanding attacker behaviors
- Identifying compromised credentials

**Important**: 
- Keep log files secure and access-restricted
- Regularly review and rotate logs
- Consider encrypting log storage in production
- Never expose log files publicly
- Use this feature in controlled environments only

**Honeypot Ethics**: The decoy system is designed for security research and attacker identification. Ensure you comply with local laws and regulations regarding honeypot deployment.

---

## 🍯 Honeypot Usage Guide

### How the Honeypot Works

1. **Normal Login Attempt**: User enters credentials
2. **First Failure**: Returns "Invalid username or password"
3. **Second Failure (Same IP + Username)**: Grants fake access!
4. **Attacker Thinks They're In**: Gets full dashboard access
5. **Everything is Logged**: All actions, pages visited, attempts recorded

### Reviewing Honeypot Data

**Via Web Interface:**
- Navigate to "Decoy Logins" page in the portal
- See all captured credentials with timestamps
- View IP addresses and devices used
- Review attacker activity logs

**Via Log Files:**
```bash
# View captured passwords
cat ./logs/decoy.log

# View authentication attempts
cat ./logs/auth.log | grep "password_attempt"

# Parse with PowerShell (Windows)
Get-Content ./logs/decoy.log | ConvertFrom-Json | Format-Table username, password_attempt, ip
```

**Via Database:**
```sql
-- View all decoy credentials
SELECT * FROM decoy_credentials;

-- View decoy session activity
SELECT * FROM decoy_audit WHERE session_id IN 
  (SELECT session_id FROM decoy_credentials);
```

### Honeypot Best Practices

✅ **Do:**
- Regularly review decoy logs for attack patterns
- Export decoy data for security analysis
- Monitor IP addresses for repeat attackers
- Use insights to strengthen real security

❌ **Don't:**
- Give Admin or Manager accounts fake sessions (protected by design)
- Expose decoy system existence to potential attackers
- Store honeypot data indefinitely without review
- Ignore repeated attacks from same IP

---

## 📞 Questions?

**Docker Issues?** Check `docker logs sap-backend`  
**Port Issues?** Verify port 3500 is available  
**Log Issues?** Check `./logs/` directory permissions  
**Database Issues?** Delete `./logs/app.sqlite3` and restart  

---

## 🎉 You're Ready!

The SAP Enterprise Portal is ready to use. Access it at **http://localhost:3500** and start by reviewing the honeypot logs and creating users.

**Happy coding!** 🚀

---

## 🔄 Docker Volume Persistence

The following directories are mounted from the container to your host:
- `./logs:/app/logs` - All log files and database
- `./uploads:/app/uploads` - Uploaded documents
- `./backups:/app/backups` - Database backups

These persist even when containers are removed, ensuring data safety.

---

**Version**: 2.0.0  
**Last Updated**: February 2026  
**Status**: Production Ready ✅  
**Docker**: Enabled 🐳  
**Honeypot**: Active 🍯  
**Logging**: Enhanced 📝  

---

## 📝 Migration Notes

If upgrading from version 1.x:
- Port changed from 3000 to 3500
- MySQL removed, SQLite only
- New honeypot system with decoy credentials
- Enhanced logging with password capture
- Docker containerization required for deployment
- Log files now in JSON format
- New database tables: `decoy_credentials`, `decoy_audit`

---
