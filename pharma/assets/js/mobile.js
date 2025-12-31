// ============ MOBILE-SPECIFIC JAVASCRIPT (CLEAN) ============

(function() {
  'use strict';

  // Wait for DOM and app.js to be ready
  if (typeof window.state === 'undefined') {
    setTimeout(() => {
      if (typeof window.state !== 'undefined') {
        initMobileApp();
      }
    }, 100);
  } else {
    initMobileApp();
  }

  function initMobileApp() {
    if (!document.getElementById('screen-login')) return;

    initMobileLogin();
    initMobileSidebar();
    initMobileBottomNav();
    initMobileNavigation();
    initMobileToast();
    initMobileLoading();
    
    // Hide splash screen
    setTimeout(() => {
      const splash = document.getElementById('splash-screen');
      if (splash) {
        splash.classList.add('hidden');
        setTimeout(() => splash.remove(), 500);
      }
    }, 2500);
  }

  // ============ MOBILE LOGIN ============
  function initMobileLogin() {
    const loginForm = document.getElementById('login-form');
    if (!loginForm) return;

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value.trim();

      if (!username) {
        showMobileToast('Please enter username', 'error');
        return;
      }

      if (typeof window.enterWorkspace === 'function') {
        const users = window.state?.users || [];
        let user = users.find(u => u.username === username && u.isActive);
        
        if (!user) {
          user = {
            id: 'u_' + Date.now(),
            username: username,
            displayName: username,
            role: 'viewer',
            isActive: true,
            password: password || '',
            createdAt: new Date().toISOString()
          };
          users.push(user);
          window.state.users = users;
          if (typeof window.saveState === 'function') {
            window.saveState();
          }
        }

        if (user.password && user.password !== password) {
          showMobileToast('Invalid password', 'error');
          return;
        }

        window.state.currentUser = user;
        if (typeof window.saveState === 'function') {
          window.saveState();
        }

        document.getElementById('screen-login').classList.remove('active');
        
        if (!window.state.currentBranch) {
          document.getElementById('screen-branch-select').classList.add('active');
          renderMobileBranchSelection();
        } else {
          document.getElementById('screen-app').classList.add('active');
          initAfterMobileLogin();
        }
      }
    });
  }

  // ============ MOBILE BRANCH SELECTION ============
  function renderMobileBranchSelection() {
    const container = document.getElementById('branch-select-buttons');
    if (!container) return;

    container.innerHTML = '';
    const branches = window.state?.branches || ['Qotour', 'Beltaj', 'Samatay', 'HOME'];

    branches.forEach(branch => {
      const card = document.createElement('button');
      card.className = 'mobile-branch-card';
      card.innerHTML = `
        <div class="branch-icon">${branch === 'HOME' ? '🏠' : '🏢'}</div>
        <div class="branch-name">${branch}</div>
      `;
      card.addEventListener('click', () => {
        selectMobileBranch(branch);
      });
      container.appendChild(card);
    });
  }

  function selectMobileBranch(branch) {
    if (typeof window.selectBranch === 'function') {
      window.selectBranch(branch);
    } else {
      window.state.currentBranch = branch;
      if (typeof window.saveState === 'function') {
        window.saveState();
      }
    }
    
    document.getElementById('screen-branch-select').classList.remove('active');
    document.getElementById('screen-app').classList.add('active');
    initAfterMobileLogin();
  }

  // ============ AFTER LOGIN INIT ============
  function initAfterMobileLogin() {
    updateMobileBranchLabel();
    renderMobileSidebar();
    updateMobileBottomNav();
    
    const defaultPage = window.state.currentPage || 'page-dashboard';
    if (typeof window.showPage === 'function') {
      window.showPage(defaultPage);
    } else {
      showMobilePage(defaultPage);
    }
  }

  // ============ MOBILE SIDEBAR (CLEAN TOGGLE) ============
  function initMobileSidebar() {
    const menuBtn = document.getElementById('btn-menu');
    const closeBtn = document.getElementById('btn-close-sidebar');
    const overlay = document.getElementById('mobile-sidebar-overlay');

    // Hamburger button - ONLY toggles body.sidebar-open
    if (menuBtn) {
      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.body.classList.toggle('sidebar-open');
      });
    }

    // Close button
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        document.body.classList.remove('sidebar-open');
      });
    }

    // Backdrop click closes sidebar
    if (overlay) {
      overlay.addEventListener('click', () => {
        document.body.classList.remove('sidebar-open');
      });
    }

    // ESC key closes sidebar
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('sidebar-open')) {
        document.body.classList.remove('sidebar-open');
      }
    });

    // Close sidebar when clicking nav items
    const navItems = document.querySelectorAll('.mobile-nav-item-sidebar');
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        setTimeout(() => {
          document.body.classList.remove('sidebar-open');
        }, 300);
      });
    });
  }

  function renderMobileSidebar() {
    const container = document.getElementById('mobile-sidebar-nav');
    if (!container) return;

    const isHome = window.state?.currentBranch === 'HOME';
    const isAllBranches = window.state?.currentBranch === 'ALL_BRANCHES';

    container.innerHTML = '';

    if (!isAllBranches) {
      addMobileNavGroup(container, 'Dashboard', [
        { id: 'page-dashboard', label: 'Branch Dashboard', icon: '📊' }
      ]);
    }

    if (isAllBranches) {
      addMobileNavGroup(container, 'Dashboard', [
        { id: 'page-all-branches', label: 'All Branches Dashboard', icon: '📊' }
      ]);
    }

    if (!isHome && !isAllBranches) {
      addMobileNavGroup(container, 'Sales', [
        { id: 'page-daily-quick-entry', label: 'Daily Quick Entry', icon: '⚡' },
        { id: 'page-sales-entry', label: 'Sales Entry', icon: '💰' },
        { id: 'page-sales-report', label: 'Sales Report', icon: '📈' }
      ]);

      addMobileNavGroup(container, 'Purchases', [
        { id: 'page-purch-invoice', label: 'Purchase Invoice', icon: '📦' },
        { id: 'page-purch-return', label: 'Purchase Return', icon: '↩️' },
        { id: 'page-purch-report', label: 'Purchase Report', icon: '📊' },
        { id: 'page-purch-returns-report', label: 'Purchase Returns Report', icon: '📋' }
      ]);

      addMobileNavGroup(container, 'Suppliers', [
        { id: 'page-sup-manage', label: 'Manage Suppliers', icon: '👥' },
        { id: 'page-sup-statement', label: 'Supplier Statement', icon: '📄' },
        { id: 'page-sup-monthly', label: 'Suppliers Monthly', icon: '📅' }
      ]);

      addMobileNavGroup(container, 'Treasury', [
        { id: 'page-cash-out', label: 'Cash Out', icon: '🏦' },
        { id: 'page-expenses-report', label: 'Expenses Report', icon: '💸' },
        { id: 'page-profit-analysis', label: 'Profit Analysis', icon: '📊' },
        { id: 'page-inventory', label: 'Inventory', icon: '📦' }
      ]);
    }

    if (isHome) {
      addMobileNavGroup(container, 'Home Wallet', [
        { id: 'page-home-dashboard', label: 'Home Dashboard', icon: '🏠' },
        { id: 'page-home-benef', label: 'Beneficiaries', icon: '👥' },
        { id: 'page-home-exp', label: 'Home Expenses', icon: '💸' },
        { id: 'page-home-report', label: 'Home Report', icon: '📊' }
      ]);
    }

    addMobileNavGroup(container, 'Settings', [
      { id: 'page-settings', label: 'System Settings', icon: '⚙️' },
      { id: 'page-users', label: 'Manage Users', icon: '👤' }
    ]);

    const logoutBtn = document.createElement('button');
    logoutBtn.className = 'mobile-nav-item-sidebar';
    logoutBtn.innerHTML = '<span class="nav-icon">⏏</span><span>Logout</span>';
    logoutBtn.addEventListener('click', () => {
      if (typeof window.logout === 'function') {
        window.logout();
      } else {
        window.state.currentUser = null;
        window.state.currentBranch = null;
        if (typeof window.saveState === 'function') {
          window.saveState();
        }
        document.getElementById('screen-app').classList.remove('active');
        document.getElementById('screen-login').classList.add('active');
      }
      document.body.classList.remove('sidebar-open');
    });
    container.appendChild(logoutBtn);
  }

  function addMobileNavGroup(container, title, items) {
    const group = document.createElement('div');
    group.className = 'mobile-nav-group';
    
    const titleEl = document.createElement('div');
    titleEl.className = 'mobile-nav-group-title';
    titleEl.textContent = title;
    group.appendChild(titleEl);

    items.forEach(item => {
      const btn = document.createElement('button');
      btn.className = 'mobile-nav-item-sidebar';
      btn.dataset.pageId = item.id;
      btn.innerHTML = `<span class="nav-icon">${item.icon}</span><span>${item.label}</span>`;
      btn.addEventListener('click', async () => {
        // Close sidebar first
        document.body.classList.remove('sidebar-open');
        
        // Small delay to allow sidebar close animation
        setTimeout(async () => {
          if (typeof window.showPage === 'function') {
            await window.showPage(item.id);
          } else {
            await showMobilePage(item.id);
          }
        }, 100);
      });
      group.appendChild(btn);
    });

    container.appendChild(group);
  }

  // ============ MOBILE BOTTOM NAV ============
  function initMobileBottomNav() {
    const navItems = document.querySelectorAll('.mobile-nav-item[data-page]');
    navItems.forEach(item => {
      item.addEventListener('click', async () => {
        const pageId = item.dataset.page;
        if (typeof window.showPage === 'function') {
          await window.showPage(pageId);
        } else {
          await showMobilePage(pageId);
        }
      });
    });
  }

  function updateMobileBottomNav() {
    const currentPage = window.state?.currentPage || 'page-dashboard';
    document.querySelectorAll('.mobile-nav-item[data-page]').forEach(item => {
      item.classList.remove('active');
      if (item.dataset.page === currentPage) {
        item.classList.add('active');
      }
    });
  }

  // ============ MOBILE PAGE NAVIGATION ============
  async function showMobilePage(pageId) {
    // Refresh from cloud before showing page (instant sync)
    if (typeof window.refreshCloudBeforeRender === 'function') {
      await window.refreshCloudBeforeRender(100, true);
    }
    
    window.state.currentPage = pageId;
    if (typeof window.saveState === 'function') {
      await window.saveState();
    }

    updateMobileBottomNav();

    document.querySelectorAll('.mobile-nav-item-sidebar').forEach(item => {
      item.classList.remove('active');
      if (item.dataset.pageId === pageId) {
        item.classList.add('active');
      }
    });

    // ========== ENFORCE SINGLE PAGE VISIBILITY ==========
    // Hide ALL pages first
    document.querySelectorAll('.page, .mobile-page, .app-page').forEach(p => {
      p.classList.remove('active');
      p.style.display = 'none';
      p.style.visibility = 'hidden';
    });

    renderMobilePageContent(pageId);
    
    // Scroll to top after a brief delay to ensure DOM is updated
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const container = document.getElementById('mobile-page-container');
      if (container) {
        container.scrollTo({ top: 0, behavior: 'instant' });
      }
      const mainContent = document.querySelector('.mobile-main-content');
      if (mainContent) {
        mainContent.scrollTo({ top: 0, behavior: 'instant' });
      }
    }, 50);
  }

  function renderMobilePageContent(pageId) {
    const container = document.getElementById('mobile-page-container');
    if (!container) return;

    // ========== ENFORCE SINGLE ACTIVE PAGE ==========
    // Hide ALL pages first (both in container and outside)
    document.querySelectorAll('.mobile-page, .page, .app-page').forEach(p => {
      p.classList.remove('active');
      p.style.display = 'none';
      p.style.visibility = 'hidden';
      p.style.height = '0';
      p.style.overflow = 'hidden';
      p.style.position = 'absolute';
      p.style.left = '-9999px';
      p.style.opacity = '0';
    });

    let pageEl = container.querySelector('#' + pageId);
    
    if (!pageEl) {
      pageEl = document.getElementById(pageId);
      
      if (pageEl && pageEl.parentElement !== container) {
        const cloned = pageEl.cloneNode(true);
        cloned.id = pageId;
        cloned.classList.add('mobile-page', 'page');
        pageEl.remove();
        container.appendChild(cloned);
        pageEl = cloned;
      } else if (!pageEl) {
        pageEl = document.createElement('section');
        pageEl.id = pageId;
        pageEl.className = 'page mobile-page app-page';
        const pageInner = document.createElement('div');
        pageInner.className = 'page-inner';
        pageEl.appendChild(pageInner);
        container.appendChild(pageEl);
      } else {
        if (pageEl.parentElement !== container) {
          container.appendChild(pageEl);
        }
      }
    }

    // Show ONLY the target page
    pageEl.classList.add('mobile-page', 'page', 'app-page', 'active');
    pageEl.style.width = '100%';
    pageEl.style.maxWidth = '100%';
    pageEl.style.margin = '0';
    pageEl.style.padding = '0';
    pageEl.style.boxSizing = 'border-box';
    pageEl.style.display = 'block';
    pageEl.style.visibility = 'visible';
    pageEl.style.height = 'auto';
    pageEl.style.overflow = 'visible';
    pageEl.style.position = 'relative';
    pageEl.style.left = 'auto';
    pageEl.style.opacity = '1';

    // Scroll to top when switching pages
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (container) {
      container.scrollTo({ top: 0, behavior: 'instant' });
    }

    if (typeof window.showPage === 'function') {
      window.showPage(pageId);
    }
  }

  // ============ MOBILE BRANCH LABEL ============
  function updateMobileBranchLabel() {
    const label = document.getElementById('mobile-branch-name');
    if (label) {
      const branch = window.state?.currentBranch || 'None';
      label.textContent = branch;
    }
  }

  // ============ MOBILE TOAST ============
  function initMobileToast() {
    if (!document.getElementById('mobile-toast')) {
      const toast = document.createElement('div');
      toast.id = 'mobile-toast';
      toast.className = 'mobile-toast';
      document.body.appendChild(toast);
    }
  }

  function showMobileToast(message, type = 'info') {
    const toast = document.getElementById('mobile-toast');
    if (!toast) return;

    toast.textContent = message;
    toast.className = `mobile-toast ${type}`;
    toast.classList.add('show');

    setTimeout(() => {
      toast.classList.remove('show');
    }, 3000);
  }

  if (typeof window.showToast === 'function') {
    const originalShowToast = window.showToast;
    window.showToast = function(message, type) {
      originalShowToast.call(this, message, type);
      showMobileToast(message, type);
    };
  } else {
    window.showToast = showMobileToast;
  }

  // ============ MOBILE LOADING ============
  function initMobileLoading() {
    const loading = document.getElementById('mobile-loading');
    if (!loading) return;

    const originalShowLoading = window.showLoading;
    const originalHideLoading = window.hideLoading;

    window.showLoading = function() {
      if (loading) loading.classList.add('show');
      if (originalShowLoading) originalShowLoading();
    };

    window.hideLoading = function() {
      if (loading) loading.classList.remove('show');
      if (originalHideLoading) originalHideLoading();
    };
  }

  // ============ INITIALIZE NAVIGATION ============
  function initMobileNavigation() {
    const logoutBtn = document.getElementById('btn-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        if (typeof window.logout === 'function') {
          window.logout();
        } else {
          window.state.currentUser = null;
          window.state.currentBranch = null;
          if (typeof window.saveState === 'function') {
            window.saveState();
          }
          document.getElementById('screen-app').classList.remove('active');
          document.getElementById('screen-login').classList.add('active');
        }
      });
    }
  }

  // Patch showPage to enforce single page visibility on mobile
  function patchShowPage() {
    if (typeof window.showPage === 'function') {
      const originalShowPage = window.showPage;
      window.showPage = async function(id) {
        // On mobile, enforce single page visibility before calling original
        if (window.innerWidth <= 768) {
          document.querySelectorAll('.page, .mobile-page, .app-page').forEach(p => {
            if (p.id !== id) {
              p.classList.remove('active');
              p.style.display = 'none';
              p.style.visibility = 'hidden';
              p.style.height = '0';
              p.style.overflow = 'hidden';
            }
          });
        }
        
        // Call original function
        await originalShowPage.call(this, id);
        
        // On mobile, scroll to top after page switch
        if (window.innerWidth <= 768) {
          setTimeout(() => {
            window.scrollTo({ top: 0, behavior: 'instant' });
            const container = document.getElementById('mobile-page-container');
            if (container) container.scrollTo({ top: 0, behavior: 'instant' });
            const mainContent = document.querySelector('.mobile-main-content');
            if (mainContent) mainContent.scrollTo({ top: 0, behavior: 'instant' });
          }, 50);
        }
      };
    }
  }

  // Patch functions to update mobile UI
  function patchMobileFunctions() {
    patchShowPage();
    
    if (typeof window.renderBranchLabel === 'function') {
      const originalRenderBranchLabel = window.renderBranchLabel;
      window.renderBranchLabel = function() {
        originalRenderBranchLabel.call(this);
        updateMobileBranchLabel();
      };
    }

    if (typeof window.selectBranch === 'function') {
      const originalSelectBranch = window.selectBranch;
      window.selectBranch = function(branch) {
        originalSelectBranch.call(this, branch);
        updateMobileBranchLabel();
        renderMobileSidebar();
        document.getElementById('screen-branch-select')?.classList.remove('active');
        document.getElementById('screen-app')?.classList.add('active');
        initAfterMobileLogin();
      };
    }

    if (typeof window.showBranchSelectionScreen === 'function') {
      const originalShowBranchSelectionScreen = window.showBranchSelectionScreen;
      window.showBranchSelectionScreen = function() {
        originalShowBranchSelectionScreen.call(this);
        document.getElementById('screen-app')?.classList.remove('active');
        document.getElementById('screen-branch-select')?.classList.add('active');
        renderMobileBranchSelection();
      };
    }

    if (typeof window.logout === 'function') {
      const originalLogout = window.logout;
      window.logout = function() {
        originalLogout.call(this);
        document.getElementById('screen-app')?.classList.remove('active');
        document.getElementById('screen-branch-select')?.classList.remove('active');
        document.getElementById('screen-login')?.classList.add('active');
      };
    }
  }

  // Initialize patches after app.js loads
  setTimeout(patchMobileFunctions, 500);

  // ============ DASHBOARD TOOLBAR SEGMENTED CONTROL UI ============
  function initDashboardToolbarUI() {
    // Get dashboard quick filter buttons
    const todayBtn = document.getElementById('dashboard-filter-today');
    const monthBtn = document.getElementById('dashboard-filter-month');
    const yearBtn = document.getElementById('dashboard-filter-year');
    const fromDate = document.getElementById('dashboard-from-date');
    const toDate = document.getElementById('dashboard-to-date');
    const quickFilters = [todayBtn, monthBtn, yearBtn].filter(Boolean);

    if (quickFilters.length === 0) return;

    // Function to update active state
    function updateActiveState(activeBtn) {
      quickFilters.forEach(btn => {
        if (btn) btn.classList.remove('active');
      });
      if (activeBtn) activeBtn.classList.add('active');
    }

    // Add click handlers for UI state (existing logic in app.js will handle date setting)
    quickFilters.forEach(btn => {
      if (!btn || btn.dataset.mobileUIPatched) return;
      btn.dataset.mobileUIPatched = 'true';
      
      // Use capture phase to set UI state before app.js handlers
      btn.addEventListener('click', function() {
        updateActiveState(btn);
      }, true);
    });

    // Remove active state when dates are manually changed
    if (fromDate && !fromDate.dataset.mobileUIPatched) {
      fromDate.dataset.mobileUIPatched = 'true';
      fromDate.addEventListener('change', () => {
        quickFilters.forEach(btn => {
          if (btn) btn.classList.remove('active');
        });
      });
    }

    if (toDate && !toDate.dataset.mobileUIPatched) {
      toDate.dataset.mobileUIPatched = 'true';
      toDate.addEventListener('change', () => {
        quickFilters.forEach(btn => {
          if (btn) btn.classList.remove('active');
        });
      });
    }
  }

  // Initialize dashboard toolbar UI after app loads
  function tryInitDashboardToolbar() {
    if (document.getElementById('dashboard-filter-today')) {
      initDashboardToolbarUI();
    } else {
      setTimeout(tryInitDashboardToolbar, 200);
    }
  }

  setTimeout(tryInitDashboardToolbar, 500);

  // Re-initialize when dashboard page is shown
  const originalShowMobilePage = showMobilePage;
  showMobilePage = async function(pageId) {
    await originalShowMobilePage.call(this, pageId);
    if (pageId === 'page-dashboard') {
      setTimeout(initDashboardToolbarUI, 200);
    }
  };

  // Expose mobile functions globally
  window.mobileApp = {
    showPage: showMobilePage,
    showToast: showMobileToast,
    updateBranchLabel: updateMobileBranchLabel,
    renderSidebar: renderMobileSidebar
  };

})();
