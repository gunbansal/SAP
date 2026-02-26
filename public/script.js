document.addEventListener('DOMContentLoaded', function() {
    const INSTANCE_KEY = 'sap_instance_id';
    const instanceId = getOrCreateInstanceId();
    const loginForm = document.getElementById('loginForm');
    const loginBtn = document.getElementById('loginBtn');
    const errorMessage = document.getElementById('errorMessage');
    const usernameInput = document.getElementById('username');
    const passwordInput = document.getElementById('password');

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

    // Check for timeout parameter in URL
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('timeout') === '1') {
        if (errorMessage) {
            errorMessage.textContent = 'Your session has expired. Please log in again.';
            errorMessage.style.display = 'block';
            errorMessage.style.backgroundColor = '#ff9800';
            errorMessage.style.color = '#fff';
        }
    }

    // Log page view (decoy)
    fetch('/api/log/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Instance-Id': instanceId },
        body: JSON.stringify({ eventType: 'page_view', page: 'login', details: { path: '/' } })
    }).catch(function() {});

    // Forgot password: show modal and log submission
    var forgotLink = document.getElementById('forgotPasswordLink');
    var forgotModal = document.getElementById('forgotPasswordModal');
    var forgotForm = document.getElementById('forgotPasswordForm');
    var resetEmail = document.getElementById('resetEmail');
    var cancelForgot = document.getElementById('cancelForgotPassword');
    var forgotMessage = document.getElementById('forgotPasswordMessage');

    if (forgotLink) {
        forgotLink.addEventListener('click', function(e) {
            e.preventDefault();
            if (forgotModal) forgotModal.style.display = 'flex';
            if (forgotMessage) { forgotMessage.style.display = 'none'; forgotMessage.textContent = ''; }
        });
    }
    if (cancelForgot) {
        cancelForgot.addEventListener('click', function() {
            if (forgotModal) forgotModal.style.display = 'none';
        });
    }
    if (forgotModal) {
        forgotModal.addEventListener('click', function(e) {
            if (e.target === forgotModal) forgotModal.style.display = 'none';
        });
    }
    if (forgotForm && resetEmail) {
        forgotForm.addEventListener('submit', function(e) {
            e.preventDefault();
            var email = resetEmail.value.trim();
            if (!email) return;
            fetch('/api/forgot-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Instance-Id': instanceId },
                body: JSON.stringify({ email: email })
            })
            .then(function() {
                forgotMessage.textContent = 'If an account exists with this email, you will receive instructions to reset your password.';
                forgotMessage.className = 'forgot-message success';
                forgotMessage.style.display = 'block';
                resetEmail.value = '';
            })
            .catch(function() {
                forgotMessage.textContent = 'Request sent. If an account exists, you will receive an email.';
                forgotMessage.className = 'forgot-message success';
                forgotMessage.style.display = 'block';
            });
        });
    }
    
    // Ensure inputs are enabled and interactive
    if (!usernameInput || !passwordInput || !loginForm) {
        console.error('Form elements not found!');
        return;
    }
    
    usernameInput.disabled = false;
    usernameInput.readOnly = false;
    usernameInput.removeAttribute('disabled');
    usernameInput.removeAttribute('readonly');
    
    passwordInput.disabled = false;
    passwordInput.readOnly = false;
    passwordInput.removeAttribute('disabled');
    passwordInput.removeAttribute('readonly');
    
    loginBtn.disabled = false;
    loginBtn.removeAttribute('disabled');
    
    // Focus on username field
    setTimeout(() => {
        usernameInput.focus();
    }, 100);
    
    console.log('Form initialized. All inputs are ready and enabled.');
    
    loginForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        const username = usernameInput.value.trim();
        const password = passwordInput.value;
        
        // Hide previous error
        errorMessage.style.display = 'none';
        
        // Validate inputs
        if (!username || !password) {
            showError('Please enter both username and password');
            return;
        }
        
        // Disable button and show loading
        loginBtn.disabled = true;
        loginBtn.classList.add('loading');
        loginBtn.querySelector('.button-text').style.display = 'none';
        loginBtn.querySelector('.button-loader').style.display = 'inline-block';
        
        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Instance-Id': instanceId,
                },
                body: JSON.stringify({
                    username: username,
                    password: password
                })
            });
            
            const data = await response.json();
            
            if (data.success) {
                // Simulate redirect to dashboard
                setTimeout(() => {
                    window.location.href = withInstance('/dashboard');
                }, 500);
            } else {
                showError(data.message || 'Login failed. Please try again.');
                resetButton();
            }
        } catch (error) {
            console.error('Login error:', error);
            showError('Connection error. Please try again.');
            resetButton();
        }
    });
    
    function showError(message) {
        errorMessage.textContent = message;
        errorMessage.style.display = 'block';
    }
    
    function resetButton() {
        loginBtn.disabled = false;
        loginBtn.classList.remove('loading');
        loginBtn.querySelector('.button-text').style.display = 'inline-block';
        loginBtn.querySelector('.button-loader').style.display = 'none';
    }
    
    // Add some visual feedback
    [usernameInput, passwordInput].forEach(input => {
        input.addEventListener('focus', function() {
            this.parentElement.classList.add('focused');
        });
        
        input.addEventListener('blur', function() {
            this.parentElement.classList.remove('focused');
        });
    });
});
