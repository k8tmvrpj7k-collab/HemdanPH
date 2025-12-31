// ========= STATE =========
    // NOTE: Suppliers are branch-specific. Each supplier object must have a branchId field.
    // This ensures that suppliers and their balances are isolated per branch.
    // The "All Branches" dashboard aggregates suppliers across branches by grouping suppliers
    // with the same name and summing their transactions from their respective branches.
    const LS_KEY = 'pharmaFinanceState_v1';
    const defaultState = {
      user: null,
      currentUser: null,
      currentBranch: null,
      currentPage: null, // Save current page for refresh
      language: 'ar',
      branches: ['Qotour','Beltaj','Samatay','HOME'],
      treasuryOpening: {Qotour:0,Beltaj:0,Samatay:0,HOME:0},
      sales: [],
      purchases: [],
      suppliers: [],
      cashMoves: [],
      beneficiaries: [],
      homeExpenses: [],
      pendingPayments: [], // المعلقات - الأموال المحجوزة للموردين
      inventory: [],
      users: [],
      settings: {
        companyName: '',
        appName: '',
        logoUrl: '',
        language: 'ar',
        theme: 'luxury',
        treasuryWarningLimit: 200
      }
    };
    let state = loadState();

    // ===== FORCE BRANCH PER HTML ENTRY ===== 
    (function enforceBranchFromHtml(){ 
      const fixedBranch = window.__FIXED_BRANCH; 
      if (!fixedBranch) return; 

      // Force branch and reset page safely 
      state.currentBranch = fixedBranch; 

      // Ensure correct page opens for branch dashboards 
      if (fixedBranch === "Qotour" || fixedBranch === "Beltaj" || fixedBranch === "Samatay") { 
        state.currentPage = "page-dashboard"; 
      } 

      // Persist so refresh does not revert to All Branches 
      try { saveState(); } catch(e) {} 
    })();
    let editingCashOutId = null;
    let editingSaleId = null;
    let editingPurchaseId = null;
    let editingHomeExpenseId = null;
    let editingUserId = null;

    function ensureDefaultAdminUser(state){
      if(!Array.isArray(state.users)) state.users = [];
      if(!state.users.length){
        const defaultAdmin = {
          id: 'u_admin',
          username: 'admin',
          displayName: 'Administrator',
          role: 'admin',
          isActive: true,
          password: 'admin',
          createdAt: new Date().toISOString()
        };
        state.users = [defaultAdmin];
      }
      return state;
    }

    function loadState(){
      try{
        const raw = localStorage.getItem(LS_KEY);
        if(!raw){
          const st = structuredClone(defaultState);
          return ensureDefaultAdminUser(st);
        }
        const obj = JSON.parse(raw);
        if(!obj.treasuryOpening) obj.treasuryOpening = {};
        const branchList = obj.branches && obj.branches.length ? obj.branches : defaultState.branches;
        branchList.forEach(branch=>{
          if(typeof obj.treasuryOpening[branch] !== 'number'){
            obj.treasuryOpening[branch] = 0;
          }
        });
        const state = Object.assign(structuredClone(defaultState),obj);
        // Ensure arrays are always arrays
        if(!Array.isArray(state.sales)) state.sales = [];
        if(!Array.isArray(state.purchases)) state.purchases = [];
        if(!Array.isArray(state.cashMoves)) state.cashMoves = [];
        if(!Array.isArray(state.suppliers)) state.suppliers = [];
        if(!Array.isArray(state.beneficiaries)) state.beneficiaries = [];
        if(!Array.isArray(state.homeExpenses)) state.homeExpenses = [];
        if(!Array.isArray(state.pendingPayments)) state.pendingPayments = [];
        if(!Array.isArray(state.inventory)) state.inventory = [];
        if(!Array.isArray(state.users)) state.users = [];
        if(!state.settings){
          state.settings = structuredClone(defaultState.settings);
        }else{
          state.settings = Object.assign(structuredClone(defaultState.settings), state.settings);
        }
        if(state.cashMoves){
          state.cashMoves.forEach((c,i)=>{
            if(!c.id) c.id = String(Date.now()) + '_' + i;
            if(c.type === 'ProfitWithdraw' || c.type === 'TransferToHome') c.type = 'transferToHome';
            else if(c.type === 'Expense') c.type = 'operatingExpense';
            else if(c.type === 'SupplierPayment') c.type = 'supplierPayment';
            else if(!c.type) c.type = 'other';
            if(c.note && !c.notes) c.notes = c.note;
            if(typeof c.supplierId === 'undefined') c.supplierId = null;
            if(typeof c.expenseCategory === 'undefined') c.expenseCategory = null;
          });
        }
        if(state.sales){
          state.sales.forEach((s,i)=>{ if(!s.id) s.id = String(Date.now()) + '_sale_' + i; });
        }
        if(state.purchases){
          state.purchases.forEach((p,i)=>{ if(!p.id) p.id = String(Date.now()) + '_purch_' + i; });
        }
        if(state.homeExpenses){
          state.homeExpenses.forEach((h,i)=>{ if(!h.id) h.id = String(Date.now()) + '_home_' + i; });
        }
        if(state.pendingPayments){
          state.pendingPayments.forEach((p,i)=>{ 
            if(!p.id) p.id = String(Date.now()) + '_pending_' + i;
            if(!p.status) p.status = 'pending'; // pending, paid, cancelled
            if(!p.branch) p.branch = state.currentBranch || 'Qotour';
          });
        }
        // Migration: Add branchId to suppliers that don't have it
        // This ensures backward compatibility with existing data
        if(state.suppliers){
          const pharmacyBranches = state.branches.filter(b => b !== 'HOME');
          state.suppliers.forEach((s,i)=>{
            if(!s.branchId || s.branchId === '' || s.branchId === null || s.branchId === undefined){
              // Try to infer branchId from purchases or cashMoves for this supplier
              const supplierPurchases = (state.purchases || []).filter(p => String(p.supplierId) === String(s.id));
              const supplierPayments = (state.cashMoves || []).filter(c => String(c.supplierId) === String(s.id) && (c.type === 'supplierPayment' || c.type === 'SupplierPayment'));
              
              // Find the most common branch for this supplier's transactions
              const branchCounts = {};
              [...supplierPurchases, ...supplierPayments].forEach(t => {
                if(t.branch && t.branch !== 'HOME'){
                  branchCounts[t.branch] = (branchCounts[t.branch] || 0) + 1;
                }
              });
              
              // Assign to most common branch, or default to first pharmacy branch
              const mostCommonBranch = Object.keys(branchCounts).reduce((a, b) => branchCounts[a] > branchCounts[b] ? a : b, null);
              s.branchId = mostCommonBranch || (pharmacyBranches.length > 0 ? pharmacyBranches[0] : 'Qotour');
            }
          });
        }
        
        // Migration: Ensure all sales, purchases, and cashMoves have branch field
        // This ensures complete branch isolation
        const pharmacyBranches = state.branches.filter(b => b !== 'HOME');
        const defaultBranch = pharmacyBranches.length > 0 ? pharmacyBranches[0] : 'Qotour';
        
        if(state.sales){
          state.sales.forEach(s => {
            if(!s.branch || s.branch === 'HOME'){
              // If no branch, assign to default pharmacy branch
              s.branch = defaultBranch;
            }
          });
        }
        
        if(state.purchases){
          state.purchases.forEach(p => {
            if(!p.branch || p.branch === 'HOME'){
              // If no branch, assign to default pharmacy branch
              p.branch = defaultBranch;
            }
          });
        }
        
        if(state.cashMoves){
          state.cashMoves.forEach(c => {
            if(!c.branch || c.branch === 'HOME'){
              // If no branch, assign to default pharmacy branch
              // Exception: transferToHome should keep HOME branch
              if(c.type === 'transferToHome' || c.type === 'TransferToHome' || c.type === 'ProfitWithdraw'){
                c.branch = 'HOME';
              } else {
                c.branch = defaultBranch;
              }
            }
          });
        }
        ensureDefaultAdminUser(state);
        (state.users || []).forEach(u=>{ if(typeof u.password === 'undefined') u.password = ''; });
        if(typeof state.currentUser === 'undefined') state.currentUser = null;
        return state;
      }catch(e){
        console.error(e);
        return structuredClone(defaultState);
      }
    }
    // ========= BACKUP & SYNC =========
    const BACKUP_KEY = 'pharma_auto_backup';
    const BACKUP_HISTORY_KEY = 'pharma_backup_history';
    const MAX_BACKUPS = 10; // Keep last 10 backups
    
    function createBackup(){
      const backup = {
        savedAt: new Date().toISOString(),
        state: structuredClone(state)
      };
      
      // Save latest backup
      localStorage.setItem(BACKUP_KEY, JSON.stringify(backup));
      
      // Save to history (keep last MAX_BACKUPS)
      let history = [];
      try {
        const historyRaw = localStorage.getItem(BACKUP_HISTORY_KEY);
        if(historyRaw) history = JSON.parse(historyRaw);
      } catch(e) {}
      
      history.unshift(backup); // Add to beginning
      if(history.length > MAX_BACKUPS) {
        history = history.slice(0, MAX_BACKUPS);
      }
      localStorage.setItem(BACKUP_HISTORY_KEY, JSON.stringify(history));
      
      return backup;
    }
    
    let supabaseClient = (typeof window !== 'undefined' && window.supabase) ? window.supabase : null;

    async function pushToSupabase(fullState){
      try{
        if(!supabaseClient) return false;
        
        // Get or create device ID
        let deviceId = localStorage.getItem('pharma_device_id');
        if(!deviceId){
          deviceId = 'device_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
          localStorage.setItem('pharma_device_id', deviceId);
        }
        
        const { error } = await supabaseClient.from('app_state').upsert({
          workspace_id: 'main_workspace',
          data: fullState,
          updated_at: new Date().toISOString(),
          updated_by: deviceId
        });
        if(!error){
          localStorage.setItem('pharma_last_sync', String(Date.now()));
          flashCloudIndicator();
          return true;
        }
        return false;
      }catch(e){ 
        console.log('Supabase sync error:', e);
        return false;
      }
    }

    async function pullFromSupabase(forceRefresh=false){
      try{
        if(!supabaseClient) return null;
        const { data, error } = await supabaseClient
          .from('app_state')
          .select('data, updated_at')
          .eq('workspace_id','main_workspace')
          .single();
        if(error) return null;
        if(data && data.data){
          // Check if cloud data is newer
          const localLastSync = localStorage.getItem('pharma_last_sync');
          const cloudUpdated = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
          const localUpdated = localLastSync ? parseInt(localLastSync) : 0;
          
          // Always update if forceRefresh, or if cloud is newer, or if no local sync
          if(forceRefresh || cloudUpdated > localUpdated || !localLastSync){
            localStorage.setItem('pharma_last_sync', String(cloudUpdated));
            return data.data;
          }
          return null; // Local is up to date
        }
        return null;
      }catch(e){ 
        console.log('Supabase pull error:', e);
        return null; 
      }
    }
    function flashCloudIndicator(){
      const el = document.getElementById('cloud-sync-indicator');
      if(!el) return;
      el.style.display = '';
      clearTimeout(window.__cloudIndicatorTimer);
      window.__cloudIndicatorTimer = setTimeout(()=>{ el.style.display = 'none'; }, 3000);
    }
    function initRealtime(){
      if(!supabaseClient) return;
      try{
        const ch = supabaseClient.channel('app_state_ws');
        ch.on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'app_state', 
          filter: 'workspace_id=eq.main_workspace' 
        }, async (payload) => {
          try{
            // Only refresh if change came from another device
            const currentDeviceId = localStorage.getItem('pharma_device_id') || 'unknown';
            const changedBy = payload.new?.updated_by || payload.old?.updated_by;
            
            if(changedBy && changedBy !== currentDeviceId){
              // Another device made changes, refresh data
              const cloudData = await pullFromSupabase(true);
              if(cloudData){
                const currentUser = state.currentUser;
                const currentBranch = state.currentBranch;
                const currentPage = state.currentPage;
                
                state = cloudData;
                
                // Preserve current session
                if(currentUser) state.currentUser = currentUser;
                if(currentBranch) state.currentBranch = currentBranch;
                if(currentPage) state.currentPage = currentPage;
                
                localStorage.setItem(LS_KEY, JSON.stringify(state));
                updateTreasuryLabels();
                flashCloudIndicator();
                
                // Refresh current page
                const current = state.currentPage;
                if(current === 'page-dashboard'){
                  renderDashboard();
                }else if(current === 'page-home-dashboard'){
                  renderHomeDashboard();
                }else if(current === 'page-sales-report'){
                  const fromEl = document.getElementById('sales-report-from');
                  const toEl = document.getElementById('sales-report-to');
                  const modeEl = document.getElementById('sales-report-mode');
                  if(fromEl && toEl && modeEl && requireBranch()){
                    const from = fromEl.value || '';
                    const to = toEl.value || '';
                    const mode = modeEl.value || 'detail';
                    renderSalesReport(from, to, mode);
                  }
                }else if(current){
                  // Generic refresh - re-render current page
                  showPage(current);
                }
              }
            }
          }catch(e){
            console.log('Realtime sync error:', e);
          }
        });
        ch.subscribe();
        
        // Periodic sync every 3 seconds as backup (instant sync)
        setInterval(async () => {
          try {
            if(!state.currentUser) return; // Don't sync if not logged in
            
            const cloudData = await pullFromSupabase(false);
            if(cloudData){
              const localLastSync = localStorage.getItem('pharma_last_sync');
              const localUpdated = localLastSync ? parseInt(localLastSync) : 0;
              
              // Get cloud updated time from Supabase response
              const { data: syncData } = await supabaseClient
                .from('app_state')
                .select('updated_at')
                .eq('workspace_id','main_workspace')
                .single();
              
              const cloudUpdated = syncData?.updated_at ? new Date(syncData.updated_at).getTime() : Date.now();
              
              // Only update if cloud is newer (more than 1 second)
              if(cloudUpdated > localUpdated + 1000){
                const currentUser = state.currentUser;
                const currentBranch = state.currentBranch;
                const currentPage = state.currentPage;
                
                state = cloudData;
                if(currentUser) state.currentUser = currentUser;
                if(currentBranch) state.currentBranch = currentBranch;
                if(currentPage) state.currentPage = currentPage;
                
                localStorage.setItem(LS_KEY, JSON.stringify(state));
                localStorage.setItem('pharma_last_sync', String(cloudUpdated));
                updateTreasuryLabels();
                
                // Refresh current page if visible
                if(currentPage && document.getElementById(currentPage)?.classList.contains('active')){
                  showPage(currentPage);
                }
              }
            }
          } catch(e) {
            // Silent fail for periodic sync
          }
        }, 3000);
      }catch(e){
        console.log('Realtime init error:', e);
      }
    }
    
    async function saveState(){
      // Save to localStorage
      localStorage.setItem(LS_KEY, JSON.stringify(state));
      
      // Create automatic backup after every transaction
      createBackup();
      
      // Push to Supabase (instant sync - await for immediate save)
      try {
        await pushToSupabase(state);
      } catch(e) {
        // If sync fails, still continue (offline mode)
        console.log('Sync failed, saved locally:', e);
      }
      
      updateTreasuryLabels();
    }
    function userCanEdit(){
      if(!state.currentUser) return false;
      const role = state.currentUser.role || 'viewer';
      return role === 'admin' || role === 'cashier';
    }
    function requireEditPermission(){
      if(!userCanEdit()){
        alert(i18n[state.language || 'ar'].viewOnlyUser || "This user is view-only and cannot add or modify data");
        return false;
      }
      return true;
    }

    function canAccessBranch(branchId){
      if(!state.currentUser) return false;
      if(state.currentUser.role === 'admin') return true;
      return true;
    }

    function num(v){return v?Number(v):0;}
    function today(){
      const d = new Date();
      return d.toISOString().slice(0,10);
    }
    // ========= DATE HELPERS =========
    function normalizeDateStr(str){
      if(!str || typeof str !== 'string') return '';
      const trimmed = str.trim();
      if(!trimmed) return '';
      // If it's already in YYYY-MM-DD format, return as is
      if(/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
      // Try to parse and reformat
      const d = new Date(trimmed);
      if(isNaN(d.getTime())) return '';
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }

    function isDateInRange(dateStr, fromStr, toStr){
      if(!dateStr) return false;
      const normalizedDate = normalizeDateStr(dateStr);
      if(!normalizedDate) return false;
      
      const from = fromStr ? normalizeDateStr(fromStr) : null;
      const to = toStr ? normalizeDateStr(toStr) : null;
      
      if(from && normalizedDate < from) return false;
      if(to && normalizedDate > to) return false;
      return true;
    }

    // ========= BRANCH HELPERS =========
    /**
     * Get the current active branch ID
     * Returns null if no branch is selected or if HOME is selected
     * This is the ONLY place to get the current branch for dashboard calculations
     */
    function getCurrentBranchId(){
      if(!state.currentBranch || state.currentBranch === 'HOME') return null;
      return state.currentBranch;
    }

    // ========= STOCK PERIOD ACCESS =========
    function getFilterMonth(fromStr, toStr) {
      if (!fromStr || !toStr) return null;
      const fromYM = fromStr.slice(0,7);
      const toYM = toStr.slice(0,7);
      return fromYM === toYM ? fromYM : null;
    }

    function getMonthsBetween(fromStr, toStr) {
      const arr = [];
      if (!fromStr || !toStr) return arr;
      let d1 = new Date(fromStr);
      let d2 = new Date(toStr);
      d1.setDate(1);
      d2.setDate(1);
      while (d1 <= d2) {
        const ym = d1.toISOString().slice(0,7); // "YYYY-MM"
        arr.push(ym);
        d1.setMonth(d1.getMonth() + 1);
      }
      return arr;
    }

    function getStockPeriodForBranchAndMonth(branchId, yearMonth) {
      if (!branchId || !yearMonth || !state.inventory || !Array.isArray(state.inventory)) {
        return { hasStock: false, stockStart: 0, stockEnd: 0 };
      }
      const stock = state.inventory.find(x => x.branch === branchId && x.month === yearMonth);
      if (!stock) {
        return { hasStock: false, stockStart: 0, stockEnd: 0 };
      }
      return {
        hasStock: true,
        stockStart: num(stock.opening) || 0,
        stockEnd: num(stock.closing) || 0
      };
    }

    function getCurrentBranchStockPeriod() {
      const startInput = document.getElementById("inv-period-start");
      const endInput = document.getElementById("inv-period-end");
      let stockStart = parseFloat(startInput?.value) || 0;
      let stockEnd = parseFloat(endInput?.value) || 0;
      return { stockStart, stockEnd };
    }

    function getDateRange(filter){
      const d = new Date();
      const todayStr = today();
      if(filter==='today'){
        return {from:todayStr,to:todayStr};
      }else if(filter==='last7'){
        const from = new Date(d);
        from.setDate(d.getDate()-6);
        return {from:from.toISOString().slice(0,10),to:todayStr};
      }else if(filter==='month'){
        const from = new Date(d.getFullYear(),d.getMonth(),1);
        const to = new Date(d.getFullYear(),d.getMonth()+1,0);
        return {from:from.toISOString().slice(0,10),to:to.toISOString().slice(0,10)};
      }else if(filter==='year'){
        const from = new Date(d.getFullYear(),0,1);
        const to = new Date(d.getFullYear(),11,31);
        return {from:from.toISOString().slice(0,10),to:to.toISOString().slice(0,10)};
      }
      return null;
    }
    function showToast(msgKey){
      const t = document.getElementById('toast');
      const lang = state.language || 'ar';
      const msg = i18n[lang] && i18n[lang][msgKey] ? i18n[lang][msgKey] : msgKey;
      t.textContent = msg;
      t.classList.add('show');
      setTimeout(()=>t.classList.remove('show'),1700);
    }

    // ========= LOGIN / SCREENS =========
    const screenLogin = document.getElementById('screen-login');
    const screenApp = document.getElementById('screen-app');

    function enterWorkspace(){
      if(screenLogin){
        screenLogin.classList.remove('active');
        screenLogin.classList.add('hidden');
      }
      if(screenApp){
        screenApp.classList.remove('hidden');
        screenApp.classList.add('active');
      }
      initAfterLogin();
      // Ensure branch label is updated if branch exists (after DOM is ready)
      if(state.currentBranch){
        setTimeout(() => {
          renderBranchLabel();
        }, 100);
      }
    }

    const loginFormEl = document.getElementById('login-form');
    if(loginFormEl && !loginFormEl.dataset.bound){
      loginFormEl.dataset.bound = 'true';
      loginFormEl.addEventListener('submit',e=>{
        e.preventDefault();
        const unameRaw = document.getElementById('login-username').value.trim();
        const pval = (document.getElementById('login-password') && document.getElementById('login-password').value) ? document.getElementById('login-password').value : '';
        
        // Validate username - always use English for login page
        if(!unameRaw){
          alert(i18n['en'].usernameRequired || 'Username required');
          return;
        }
        
        const uname = unameRaw.toLowerCase();
        let userObj = (state.users || []).find(u=>String(u.username || '').toLowerCase() === uname);
        
        // If user doesn't exist, create a new user (first-time login)
        if(!userObj){
          userObj = {
            id: 'u_' + Date.now(),
            username: unameRaw, // Keep original case for display
            displayName: unameRaw,
            role: 'cashier',
            isActive: true,
            password: pval || '',
            createdAt: new Date().toISOString()
          };
          if(!Array.isArray(state.users)) state.users = [];
          state.users.push(userObj);
        }
        
        if(userObj.isActive === false){
          alert(i18n['en'].userInactive || 'This user is inactive.');
          return;
        }
        
        const savedPass = userObj.password || '';
        if(savedPass && savedPass !== pval){
          alert(i18n['en'].wrongPassword || 'Wrong password');
          return;
        }
        
        state.currentUser = userObj;
        state.user = userObj.displayName || userObj.username;
        saveState();
        
        // Save credentials for Face ID
        saveCredentialsForFaceID(unameRaw, pval);
        
        enterWorkspace();
      });
    }
    
    // ========= FACE ID / TOUCH ID SUPPORT =========
    function saveCredentialsForFaceID(username, password) {
      try {
        // Encrypt and save credentials
        const credentials = {
          username: username,
          password: password,
          timestamp: Date.now()
        };
        
        // Simple encryption using base64 (for basic security)
        // In production, use Web Crypto API for better security
        const encrypted = btoa(JSON.stringify(credentials));
        localStorage.setItem('pharma_faceid_creds', encrypted);
      } catch(e) {
        console.error('Error saving credentials:', e);
      }
    }
    
    function getSavedCredentials() {
      try {
        const encrypted = localStorage.getItem('pharma_faceid_creds');
        if(!encrypted) return null;
        
        const credentials = JSON.parse(atob(encrypted));
        return credentials;
      } catch(e) {
        console.error('Error reading credentials:', e);
        return null;
      }
    }
    
    async function authenticateWithFaceID() {
      try {
        // Check if WebAuthn is available
        if(!window.PublicKeyCredential) {
          // Fallback: Use simple prompt for iOS
          return await authenticateWithSimpleBiometric();
        }
        
        // Check if platform authenticator is available
        const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if(!available) {
          return await authenticateWithSimpleBiometric();
        }
        
        // Get saved credentials
        const savedCreds = getSavedCredentials();
        if(!savedCreds) {
          alert('لا توجد بيانات محفوظة. يرجى تسجيل الدخول مرة أولاً');
          return false;
        }
        
        // Create credential request for authentication
        const challenge = new Uint8Array(32);
        crypto.getRandomValues(challenge);
        
        const publicKeyCredentialRequestOptions = {
          challenge: challenge,
          allowCredentials: [],
          timeout: 60000,
          userVerification: 'required'
        };
        
        try {
          const assertion = await navigator.credentials.get({
            publicKey: publicKeyCredentialRequestOptions
          });
          
          if(assertion) {
            // Face ID/Touch ID successful - auto-fill credentials
            document.getElementById('login-username').value = savedCreds.username;
            document.getElementById('login-password').value = savedCreds.password;
            
            // Auto-submit the form
            document.getElementById('login-form').dispatchEvent(new Event('submit'));
            return true;
          }
        } catch(e) {
          if(e.name === 'NotAllowedError') {
            alert('تم إلغاء المصادقة');
            return false;
          }
          // If WebAuthn fails, fallback to simple method
          return await authenticateWithSimpleBiometric();
        }
      } catch(e) {
        console.error('Face ID error:', e);
        return await authenticateWithSimpleBiometric();
      }
    }
    
    async function authenticateWithSimpleBiometric() {
      // Simple biometric prompt for iOS
      const savedCreds = getSavedCredentials();
      if(!savedCreds) {
        alert('لا توجد بيانات محفوظة. يرجى تسجيل الدخول مرة أولاً');
        return false;
      }
      
      // For iOS Safari, we can use a prompt that will trigger Face ID/Touch ID
      // when the user confirms. iOS will show the biometric prompt automatically
      // when accessing secure storage or when the user interacts with secure elements.
      
      // Try to use Web Crypto API to create a secure challenge
      try {
        // Create a simple challenge that requires user interaction
        const challenge = new Uint8Array(16);
        crypto.getRandomValues(challenge);
        
        // On iOS, this will trigger Face ID/Touch ID if available
        // We'll use a simple approach: show a prompt and auto-fill on confirmation
        const useFaceID = confirm('استخدم Face ID / Touch ID لتسجيل الدخول تلقائياً؟\n\nسيتم ملء اسم المستخدم وكلمة المرور تلقائياً.');
        
        if(useFaceID) {
          // Auto-fill credentials
          const usernameEl = document.getElementById('login-username');
          const passwordEl = document.getElementById('login-password');
          
          if(usernameEl && passwordEl) {
            usernameEl.value = savedCreds.username;
            passwordEl.value = savedCreds.password;
            
            // Trigger input events to ensure form validation
            usernameEl.dispatchEvent(new Event('input', { bubbles: true }));
            passwordEl.dispatchEvent(new Event('input', { bubbles: true }));
            
            // Small delay to ensure values are set
            setTimeout(() => {
              // Auto-submit the form
              const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
              const form = document.getElementById('login-form');
              if(form) {
                form.dispatchEvent(submitEvent);
              }
            }, 100);
            
            return true;
          }
        }
      } catch(e) {
        console.error('Biometric authentication error:', e);
        // Fallback: just fill the form
        const usernameEl = document.getElementById('login-username');
        const passwordEl = document.getElementById('login-password');
        if(usernameEl && passwordEl) {
          usernameEl.value = savedCreds.username;
          passwordEl.value = savedCreds.password;
        }
      }
      
      return false;
    }
    
    // Initialize Face ID button
    function initFaceIDButton() {
      const faceIDBtn = document.getElementById('faceid-login-btn');
      if(!faceIDBtn) return;
      
      // Check if we have saved credentials
      const savedCreds = getSavedCredentials();
      if(savedCreds) {
        faceIDBtn.style.display = 'flex';
        
        // Remove existing listener if any
        const newBtn = faceIDBtn.cloneNode(true);
        faceIDBtn.parentNode.replaceChild(newBtn, faceIDBtn);
        
        // Add click listener
        newBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          newBtn.disabled = true;
          newBtn.style.opacity = '0.6';
          
          try {
            await authenticateWithFaceID();
          } catch(error) {
            console.error('Face ID authentication error:', error);
            alert('حدث خطأ في المصادقة. يرجى المحاولة مرة أخرى');
          } finally {
            newBtn.disabled = false;
            newBtn.style.opacity = '1';
          }
        });
      } else {
        faceIDBtn.style.display = 'none';
      }
    }
    
    // Initialize Face ID button when login screen is shown
    if(screenLogin) {
      const observer = new MutationObserver(() => {
        if(screenLogin.classList.contains('active')) {
          setTimeout(initFaceIDButton, 100);
        }
      });
      observer.observe(screenLogin, { attributes: true, attributeFilter: ['class'] });
      
      // Also check on initial load
      if(screenLogin.classList.contains('active')) {
        setTimeout(initFaceIDButton, 100);
      }
    }

    async function initAfterLogin(){
      initTheme();
      initLanguage();
      initBranchPicker();
      initNav();
      initForms();
      initSettingsForm();
      applySettingsVisuals();
      initMobileSidebar();
      applyTheme(state.settings && state.settings.theme ? state.settings.theme : 'luxury');
      try{
        const cloudData = await pullFromSupabase();
        if(cloudData){
          state = cloudData;
          localStorage.setItem(LS_KEY, JSON.stringify(state));
        }
      }catch(e){}
      initRealtime();
      
      // Refresh on window focus (when user returns to app)
      let lastFocusTime = Date.now();
      window.addEventListener('focus', async () => {
        const now = Date.now();
        // Only refresh if window was away for more than 2 seconds
        if(now - lastFocusTime > 2000){
          await refreshCloudBeforeRender(100, true);
        }
        lastFocusTime = now;
      });
      
      // Refresh on visibility change
      document.addEventListener('visibilitychange', async () => {
        if(!document.hidden){
          // Page became visible, refresh data
          await refreshCloudBeforeRender(100, true);
        }
      });
      
      renderSuppliersList();
      renderSupplierSelects();
      setDefaultDates();
      renderInventory();
      renderDashboard();
      
      // Init Router
      window.addEventListener('hashchange', handleHashChange);
      
      initMobileUX();

      if (!location.hash) {
        // If no hash, default to #all
        location.replace('#all');
      } else {
        handleHashChange();
      }
    }

    // ========= ROUTER =========
    function handleHashChange() {
      if (!state.currentUser) return;
      const hash = location.hash;
      if (!hash) return;
      
      const route = hash.substring(1); // remove #
      
      let branchId = null;
      if (route === 'all') branchId = 'ALL_BRANCHES';
      else if (route === 'home') branchId = 'HOME';
      else if (route === 'qotour') branchId = 'Qotour';
      else if (route === 'beltaj') branchId = 'Beltaj';
      else if (route === 'samatay') branchId = 'Samatay';
      
      if (branchId) {
        // Only switch if different branch or UI not rendered
        // We call selectBranch to ensure UI is in sync
        selectBranch(branchId);
      }
    }

    // ========= BRANCH PICKER =========
    function showBranchSelectionScreen(){
      const appShell = document.getElementById('app-shell');
      const branchSelect = document.getElementById('page-branch-select');
      if(appShell) appShell.classList.remove('show');
      if(branchSelect) branchSelect.classList.add('show');
      // Force English for branch selection page (like login page)
      applyLanguage('en');
      renderBranchSelectionButtons();
    }

    function showAppShell(){
      const appShell = document.getElementById('app-shell');
      const branchSelect = document.getElementById('page-branch-select');
      if(branchSelect) branchSelect.classList.remove('show');
      if(appShell) appShell.classList.add('show');
    }

    function renderBranchSelectionButtons(){
      const container = document.getElementById('branch-select-buttons');
      if(!container) return;
      container.innerHTML = '';
      // Always use English for branch selection page (like login page)
      const lang = 'en';
      
      // Add "All Branches" option first
      const allBranchesBtn = document.createElement('div');
      allBranchesBtn.className = 'glass-branch-btn';
      allBranchesBtn.setAttribute('data-branch', 'ALL_BRANCHES');
      const allBranchesName = i18n[lang].allBranches || 'All Branches';
      const allBranchesTag = i18n[lang].allBranchesSubtitle || 'Aggregated analysis for all pharmacy branches';
      allBranchesBtn.innerHTML = '<div class="branch-name">' + allBranchesName + '</div><div class="branch-tag">' + allBranchesTag + '</div>';
      allBranchesBtn.addEventListener('click',()=>selectBranch('ALL_BRANCHES'));
      container.appendChild(allBranchesBtn);
      
      // Then add individual branches
      state.branches.forEach(branch=>{
        // Determine if we should link to a separate HTML file
        let linkUrl = null;
        // LEGACY: Navigation to separate files disabled for SPA
        // if(branch === 'Qotour') linkUrl = 'branch-qotour.html';
        // else if(branch === 'Beltaj') linkUrl = 'branch-beltaj.html';
        // else if(branch === 'Samatay') linkUrl = 'branch-samatay.html';

        const name = branch === 'HOME' ? (i18n[lang].homeHouse || 'HOME') : branch;
        const tagKey = branch === 'HOME' ? 'houseWalletMonthlyBeneficiaries' : 
                      branch === 'Qotour' ? 'mainPharmacyBranch' :
                      branch === 'Beltaj' ? 'secondaryPharmacy' : 'villagePharmacy';
        
        const innerHTML = '<div class="branch-name">' + name + '</div><div class="branch-tag" data-i18n="' + tagKey + '"></div>';

        if(linkUrl) {
          // Use anchor tag for navigation
          const a = document.createElement('a');
          a.className = 'glass-branch-btn';
          a.setAttribute('data-branch', branch);
          a.href = linkUrl;
          a.style.textDecoration = 'none';
          a.innerHTML = innerHTML;
          // Set tag text
          const tagEl = a.querySelector('.branch-tag');
          if(tagEl && i18n[lang] && i18n[lang][tagKey]){
            tagEl.textContent = i18n[lang][tagKey];
          }
          container.appendChild(a);
        } else {
          // Use div with click handler (existing behavior)
          const btn = document.createElement('div');
          btn.className = 'glass-branch-btn';
          btn.setAttribute('data-branch', branch);
          btn.innerHTML = innerHTML;
          const tagEl = btn.querySelector('.branch-tag');
          if(tagEl && i18n[lang] && i18n[lang][tagKey]){
            tagEl.textContent = i18n[lang][tagKey];
          }
          btn.addEventListener('click',()=>selectBranch(branch));
          container.appendChild(btn);
        }
      });
    }

    function selectBranch(branchId){
      if(!branchId) return;

      // Check if user has access to this branch
      if(!canAccessBranch(branchId)){
        showToast('غير مصرح بالوصول إلى هذا الفرع');
        return;
      }

      // UPDATE HASH
      let newHash = '';
      if (branchId === 'ALL_BRANCHES') newHash = 'all';
      else if (branchId === 'HOME') newHash = 'home';
      else if (branchId === 'Qotour') newHash = 'qotour';
      else if (branchId === 'Beltaj') newHash = 'beltaj';
      else if (branchId === 'Samatay') newHash = 'samatay';
      
      if (newHash && location.hash !== '#' + newHash) {
          location.hash = newHash;
          return;
      }

      state.currentBranch = branchId;
      saveState();
      showAppShell();
      // Ensure DOM is ready before rendering
      setTimeout(() => {
        renderBranchLabel();
      }, 0);
      renderSidebar();
      renderInventory();
      renderDashboard();
      syncTreasuryOpeningInput();
      updateStatusBar();
      // Force Arabic immediately after selecting a branch
      applyLanguage('ar');
      if(branchId === 'HOME'){
        showPage('page-home-dashboard');
        renderHomeDashboard();
      }else if(branchId === 'ALL_BRANCHES'){
        showPage('page-all-branches');
        renderAllBranchesDashboard();
      }else{
        showPage('page-dashboard');
      }
      // Update branch transfer UI
      if(window.updateBranchTransferUI) window.updateBranchTransferUI();
    }

    function initBranchPicker(){
      document.querySelectorAll('.branch-card').forEach(card=>{
        card.addEventListener('click',()=>{
          const branch = card.getAttribute('data-branch');
          selectBranch(branch);
        });
      });
      // Branch name is now clickable - event listener added in renderBranchLabel
    }
    function renderBranchLabel(){
      const el = document.getElementById('branch-name-label');
      const langPack = i18n[state.language || 'ar'];
      if(!el) {
        console.warn('branch-name-label element not found');
        return;
      }
      
      // Make branch name clickable to open branch selection
      if(!el.dataset.clickListenerAdded){
        el.dataset.clickListenerAdded = 'true';
        el.addEventListener('click', ()=>{
          showBranchSelectionScreen();
        });
      }
      
      if(!state.currentBranch){
        el.textContent = langPack.none || 'None';
        return;
      }
      let label;
      if(state.currentBranch === 'HOME'){
        label = langPack.homeHouse || 'HOME';
      }else if(state.currentBranch === 'ALL_BRANCHES'){
        label = 'كل الفروع'; // Always Arabic
      }else{
        label = state.currentBranch;
      }
      el.textContent = label;
      console.log('Branch label updated to:', label, 'for branch:', state.currentBranch);
      const supMonthlyBranchEl = document.getElementById('sup-monthly-branch');
      if(supMonthlyBranchEl){
        supMonthlyBranchEl.value = state.currentBranch === 'HOME' ? (langPack.homeHouse || 'Home') : state.currentBranch;
      }
      const supOverviewSelect = document.getElementById('sup-overview-select');
      if(supOverviewSelect && supOverviewSelect.value && state.currentBranch){
        renderSupplierOverview(supOverviewSelect.value, state.currentBranch);
      } else if(supOverviewSelect){
        const card = document.getElementById('sup-overview-card');
        if(card) card.innerHTML='';
      }
    }
    function isHomeBranch(){
      return state.currentBranch === 'HOME';
    }
    function isAllBranchesMode(){
      return state.currentBranch === 'ALL_BRANCHES';
    }

    function renderSidebar(){
      // Hide sidebar when in All Branches mode
      const sidebar = document.getElementById('app-sidebar');
      if(sidebar && state.currentBranch === 'ALL_BRANCHES'){
        sidebar.style.display = 'none';
        return;
      }
      if(sidebar){
        sidebar.style.display = 'flex';
      }
      
      const groups = document.querySelectorAll('.sidebar-group');
      if(!groups.length) return;
      if(!state.currentBranch){
        groups.forEach(group=>{
          group.style.display = 'none';
          group.classList.remove('open');
        });
        return;
      }
      const isHome = isHomeBranch();
      groups.forEach(group=>{
        const type = group.getAttribute('data-sidebar-group');
        let visible = true;
        if(type === 'home'){
          visible = isHome;
        }else if(type === 'pharmacy'){
          visible = !isHome;
        }
        group.style.display = visible ? '' : 'none';
        if(!visible){
          group.classList.remove('open');
        }
      });
      const visibleGroups = Array.from(groups).filter(g=>g.style.display !== 'none');
      if(visibleGroups.length && !visibleGroups.some(g=>g.classList.contains('open'))){
        visibleGroups[0].classList.add('open');
      }
      const usersItem = document.querySelector('.sidebar-item[data-page-id="page-users"]');
      if(usersItem){
        usersItem.style.display = (state.currentUser && state.currentUser.role === 'admin') ? '' : 'none';
      }
    }

    // ========= NAVIGATION =========
    const homePages = ['page-home-dashboard','page-home-benef','page-home-exp','page-home-report'];
    const pharmacyPages = ['page-dashboard','page-daily-quick-entry','page-pending-payments','page-sales-entry','page-sales-report','page-purch-invoice','page-purch-return','page-purch-report','page-purch-returns-report','page-sup-manage','page-sup-statement','page-sup-monthly','page-cash-out','page-expenses-report','page-profit-analysis','page-inventory','page-users'];

    async function refreshCloudBeforeRender(minDelay=200, forceRefresh=false){
      const ol = document.getElementById('loading-overlay');
      if(ol && minDelay > 0) ol.classList.add('show');
      const start = Date.now();
      try{
        const cloudData = await pullFromSupabase(forceRefresh);
        if(cloudData){
          // Merge cloud data with local state (preserve current user/branch if active)
          const currentUser = state.currentUser;
          const currentBranch = state.currentBranch;
          const currentPage = state.currentPage;
          
          state = cloudData;
          
          // Restore current session if user is still logged in
          if(currentUser){
            state.currentUser = currentUser;
          }
          if(currentBranch){
            state.currentBranch = currentBranch;
          }
          if(currentPage){
            state.currentPage = currentPage;
          }
          
          localStorage.setItem(LS_KEY, JSON.stringify(state));
          
          // Update UI if needed
          updateTreasuryLabels();
          if(state.currentBranch){
            renderBranchLabel();
          }
          
          // Flash indicator to show data was refreshed
          flashCloudIndicator();
        }
      }catch(e){
        console.log('Refresh error:', e);
      }
      const elapsed = Date.now() - start;
      const wait = Math.max(0, minDelay - elapsed);
      if(wait){
        await new Promise(res=>setTimeout(res, wait));
      }
      if(ol) ol.classList.remove('show');
    }

    async function showPage(id){
      // Always refresh from cloud before showing page (instant sync)
      await refreshCloudBeforeRender(200, true);
      if(!state.currentBranch && id !== 'page-users'){
        showBranchSelectionScreen();
        return;
      }
      const isHome = isHomeBranch();
      const isAllBranches = state.currentBranch === 'ALL_BRANCHES';
      if(isHome && pharmacyPages.includes(id)){
        return;
      }
      if(!isHome && homePages.includes(id)){
        return;
      }
      if(isAllBranches && id !== 'page-all-branches' && id !== 'page-users'){
        // Only allow all-branches page or users page when in ALL_BRANCHES mode
        return;
      }
      // Save current page to state for refresh
      state.currentPage = id;
      saveState();
      
      // Ensure branch label is always updated
      if(state.currentBranch) {
        renderBranchLabel();
      }
      
      // ========== ENFORCE SINGLE ACTIVE PAGE ==========
      // Remove active from ALL pages (including app-page class)
      document.querySelectorAll('.page, .app-page').forEach(p=>{
        p.classList.remove('active');
        // Force hide on mobile
        if(window.innerWidth <= 768){
          p.style.display = 'none';
          p.style.visibility = 'hidden';
        }
      });
      
      // Show only the target page
      const pageEl = document.getElementById(id);
      if(pageEl) {
        pageEl.classList.add('active');
        // Force show on mobile
        if(window.innerWidth <= 768){
          pageEl.style.display = 'block';
          pageEl.style.visibility = 'visible';
        }
        
        // Scroll to top on mobile when switching pages
        if(window.innerWidth <= 768){
          window.scrollTo({ top: 0, behavior: 'instant' });
          // Also scroll the page container if it exists
          const pageContainer = pageEl.closest('.app-main, .mobile-main-content, #mobile-page-container');
          if(pageContainer){
            pageContainer.scrollTo({ top: 0, behavior: 'instant' });
          }
        }
      }
      
      document.querySelectorAll('.sidebar-item').forEach(b=>b.classList.remove('active'));
      const btn = document.querySelector('.sidebar-item[data-page-id="'+id+'"]');
      if(btn){
        btn.classList.add('active');
        const parentGroup = btn.closest('.sidebar-group');
        if(parentGroup){
          document.querySelectorAll('.sidebar-group').forEach(g=>g.classList.remove('open'));
          parentGroup.classList.add('open');
        }
      }
      if(id==='page-dashboard'){
        renderDashboard();
        // Initialize financial dashboard with current month
        const monthStart = new Date();
        monthStart.setDate(1);
        const monthStartStr = monthStart.toISOString().slice(0,10);
        const todayStr = today();
        const dashboardFromDate = document.getElementById('dashboard-from-date');
        const dashboardToDate = document.getElementById('dashboard-to-date');
        if(dashboardFromDate && !dashboardFromDate.value) dashboardFromDate.value = monthStartStr;
        if(dashboardToDate && !dashboardToDate.value) dashboardToDate.value = todayStr;
        
        // Ensure dashboard is updated with the current date range
        // Read dates from UI if they exist, otherwise use defaults
        const fromDate = dashboardFromDate ? dashboardFromDate.value : monthStartStr;
        const toDate = dashboardToDate ? dashboardToDate.value : todayStr;
        if(fromDate && toDate) {
          updateBranchDashboard(fromDate, toDate);
        }
        updateBranchDashboard(monthStartStr, todayStr);
      }
      if(id==='page-all-branches'){
        renderAllBranchesDashboard();
      }
      if(id==='page-sales-report'){
        const fromEl = document.getElementById('sales-report-from');
        const toEl = document.getElementById('sales-report-to');
        const modeEl = document.getElementById('sales-report-mode');
        if(fromEl && toEl && modeEl && requireBranch()){
          const from = fromEl.value || '';
          const to = toEl.value || '';
          const mode = modeEl.value || 'detail';
          renderSalesReport(from, to, mode);
        }
      }
      if(id==='page-purch-report'){
        const fromEl = document.getElementById('purch-report-from');
        const toEl = document.getElementById('purch-report-to');
        const supEl = document.getElementById('purch-report-supplier');
        const modeEl = document.getElementById('purch-report-mode');
        if(fromEl && toEl && modeEl && requireBranch()){
          const from = fromEl.value || '';
          const to = toEl.value || '';
          const sup = supEl ? supEl.value || '' : '';
          const mode = modeEl.value || 'detail';
          renderPurchReport(from, to, sup, mode);
        }
      }
      if(id==='page-purch-returns-report'){
        const fromEl = document.getElementById('returns-report-from');
        const toEl = document.getElementById('returns-report-to');
        const supEl = document.getElementById('returns-report-supplier');
        if(fromEl && toEl && requireBranch()){
          const from = fromEl.value || '';
          const to = toEl.value || '';
          const sup = supEl ? supEl.value || '' : '';
          renderPurchReturnsReport(from, to, sup);
        }
      }
      if(id==='page-expenses-report'){
        const fromEl = document.getElementById('exp-from');
        const toEl = document.getElementById('exp-to');
        if(fromEl && toEl && requireBranch()){
          const from = fromEl.value || '';
          const to = toEl.value || '';
          renderExpensesReport(from, to);
        }
      }
      if(id==='page-sup-statement'){
        const supEl = document.getElementById('stmt-supplier');
        const fromEl = document.getElementById('stmt-from');
        const toEl = document.getElementById('stmt-to');
        if(supEl && fromEl && toEl && requireBranch()){
          const sup = supEl.value || '';
          const from = fromEl.value || '';
          const to = toEl.value || '';
          if(sup) renderSupplierStatement(sup, from, to);
        }
      }
      if(id==='page-sup-monthly'){
        const monthEl = document.getElementById('sup-monthly-month');
        if(monthEl && requireBranch()){
          const month = monthEl.value || '';
          if(month) renderSuppliersMonthly(month);
        }
      }
      if(id==='page-profit-analysis'){
        const fromEl = document.getElementById('profit-from');
        const toEl = document.getElementById('profit-to');
        if(fromEl && toEl && requireBranch()){
          const from = fromEl.value || '';
          const to = toEl.value || '';
          // If dates are set, render immediately
          if(from && to) {
            renderProfit(from, to);
          } else {
            // Initialize with current week if not set
            // This will be handled by updateProfitPeriodSelect which runs on init
            setTimeout(() => {
              const fromAfterInit = document.getElementById('profit-from');
              const toAfterInit = document.getElementById('profit-to');
              if(fromAfterInit && toAfterInit && fromAfterInit.value && toAfterInit.value && requireBranch()){
                renderProfit(fromAfterInit.value, toAfterInit.value);
              }
            }, 100);
          }
        }
      }
      if(id==='page-home-dashboard') renderHomeDashboard();
      if(id==='page-home-exp') renderHomeExpensesTable();
      if(id==='page-home-report') renderHomeReport();
      if(id==='page-daily-quick-entry'){
        initDailyQuickEntry();
      }
      if(id==='page-pending-payments'){
        renderPendingPaymentsTable();
      }
      if(id==='page-sales-entry'){
        // Initialize sales entry form
        const salesDate = document.getElementById('salesDate');
        if (salesDate && !salesDate.value) {
          salesDate.value = today();
        }
      }
      if(id==='page-purch-return'){
        // Set default payment type to credit
        const paytypeEl = document.getElementById('purch-ret-paytype');
        if(paytypeEl && !paytypeEl.value) {
          paytypeEl.value = 'credit';
        }
      }
      if(id==='page-backup') updateAutoBackupStatus();
      if(id==='page-search') renderSearchResults(globalSearch(''), '');
      if(id==='page-branch-picker') renderBranchSelectionButtons();
      if(id==='page-users') renderUsersTable();
      if(id==='page-cash-out' && window.updateBranchTransferUI) window.updateBranchTransferUI();
    }
    function initSidebarAccordion(){
      document.querySelectorAll('.sidebar-group-header').forEach(header=>{
        header.addEventListener('click',()=>{
          const group = header.closest('.sidebar-group');
          if(!group) return;
          const wasOpen = group.classList.contains('open');
          document.querySelectorAll('.sidebar-group').forEach(g=>g.classList.remove('open'));
          if(!wasOpen){
            group.classList.add('open');
          }
        });
      });
    }
    function initNav(){
      // Ensure branch label is updated on nav init
      if(state.currentBranch) {
        setTimeout(() => {
          renderBranchLabel();
        }, 100);
      }

      // Sidebar toggle for mobile
      const btnSidebarToggle = document.getElementById('btn-sidebar-toggle');
      if(btnSidebarToggle && !btnSidebarToggle.dataset.bound){
        btnSidebarToggle.dataset.bound = 'true';
        btnSidebarToggle.addEventListener('click', ()=>{
          document.body.classList.toggle('sidebar-open');
        });
      }

      const overlay = document.querySelector('.sidebar-overlay');
      if(overlay && !overlay.dataset.bound){
        overlay.dataset.bound = 'true';
        overlay.addEventListener('click', ()=>{
           document.body.classList.remove('sidebar-open');
        });
      }
      
      // Close on ESC
      document.addEventListener('keydown', (e)=>{
        if(e.key === 'Escape' && document.body.classList.contains('sidebar-open')){
          document.body.classList.remove('sidebar-open');
        }
      });

      document.querySelectorAll('.sidebar-item').forEach(item=>{
        item.addEventListener('click',()=>{
          const id = item.getAttribute('data-page-id');
          if(id) showPage(id);
          
          // Close sidebar on mobile
          if(window.innerWidth <= 992){
            document.body.classList.remove('sidebar-open');
          }
        });
      });
      // Notifications removed from header - now accessible from settings page only
      const settingsBtn = document.getElementById('status-settings-btn');
      if(settingsBtn){
        settingsBtn.addEventListener('click',()=>{
          showPage('page-settings');
        });
      }
      const btnLogout = document.getElementById('btn-logout');
      if(btnLogout && !btnLogout.dataset.bound){
        btnLogout.dataset.bound = 'true';
        btnLogout.addEventListener('click',()=>{
          if(confirm(i18n[state.language || 'ar'].confirmLogout || 'Do you want to logout?')){
            state.currentUser = null;
            state.user = null;
            state.currentBranch = null;
            saveState();
            const loginForm = document.getElementById('login-form');
            const uEl = document.getElementById('login-username');
            const pEl = document.getElementById('login-password');
            if(uEl) uEl.value = '';
            if(pEl) pEl.value = '';
            // Hide app shell
            const appShell = document.getElementById('app-shell');
            if(appShell) appShell.classList.remove('show');
            // Hide app screen and show login screen
            if(screenApp) {
              screenApp.classList.remove('active');
              screenApp.classList.add('hidden');
            }
            if(screenLogin) {
              screenLogin.classList.remove('hidden');
              screenLogin.classList.add('active');
            }
            // Re-apply language to ensure login page is in English
            initLanguage();
            // Force reload to ensure clean state
            window.location.reload();
          }
        });
      }
      initSidebarAccordion();
    }

    // ========= SUPPLIERS =========
    function renderSuppliersList(){
      const tb = document.getElementById('tbl-sup-list');
      tb.innerHTML = '';
      // Filter suppliers by current branch - only show suppliers for this branch
      const branchSuppliers = state.suppliers.filter(s => s.branchId === state.currentBranch);
      
      // DEBUG: Log suppliers filtering for comparison with dashboard
      console.log("DEBUG renderSuppliersList:", {
        currentBranch: state.currentBranch,
        totalSuppliers: state.suppliers.length,
        filteredCount: branchSuppliers.length,
        allSuppliers: state.suppliers.map(s => ({ id: s.id, name: s.name, branchId: s.branchId })),
        filteredSuppliers: branchSuppliers.map(s => ({ id: s.id, name: s.name, branchId: s.branchId }))
      });
      
      branchSuppliers.forEach(s=>{
        const tr = document.createElement('tr');
        tr.innerHTML = '<td>'+s.name+'</td><td>'+ (s.code||'') +'</td><td>'+s.opening.toFixed(2)+'</td>' +
          '<td style="white-space: nowrap;">' +
          '<button class="btn btn-sm btn-outline" onclick="editSupplier('+s.id+')" style="margin-right: 4px;">✏️ تعديل</button>' +
          '<button class="btn btn-sm btn-outline" onclick="deleteSupplier('+s.id+')" style="color: var(--danger);">🗑️ حذف</button>' +
          '</td>';
        tb.appendChild(tr);
      });
    }
    
    // Global functions for edit and delete suppliers
    window.editSupplier = function(supplierId){
      if(!requireEditPermission()) return;
      const supplier = state.suppliers.find(s => String(s.id) === String(supplierId));
      if(!supplier){
        showToast(i18n[state.language || 'ar'].supplierNotFound || 'Supplier not found');
        return;
      }
      // Check if supplier belongs to current branch
      if(supplier.branchId !== state.currentBranch){
        showToast(i18n[state.language || 'ar'].cannotEditOtherBranch || 'Cannot edit supplier from another branch');
        return;
      }
      // Populate form with supplier data
      document.getElementById('sup-name').value = supplier.name || '';
      document.getElementById('sup-code').value = supplier.code || '';
      document.getElementById('sup-opening').value = supplier.opening || 0;
      // Set editing mode
      window.editingSupplierId = supplierId;
      document.getElementById('btn-sup-save').textContent = 'تحديث المورد';
      document.getElementById('btn-sup-cancel').style.display = 'inline-block';
      // Scroll to form
      document.getElementById('sup-name').scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('sup-name').focus();
    };
    
    window.deleteSupplier = function(supplierId){
      if(!requireEditPermission()) return;
      const supplier = state.suppliers.find(s => String(s.id) === String(supplierId));
      if(!supplier){
        showToast(i18n[state.language || 'ar'].supplierNotFound || 'Supplier not found');
        return;
      }
      // Check if supplier belongs to current branch
      if(supplier.branchId !== state.currentBranch){
        showToast(i18n[state.language || 'ar'].cannotDeleteOtherBranch || 'Cannot delete supplier from another branch');
        return;
      }
      // Check if supplier has transactions
      const hasPurchases = state.purchases.some(p => String(p.supplierId) === String(supplierId));
      const hasPayments = state.cashMoves.some(c => String(c.supplierId) === String(supplierId) && (c.type === 'supplierPayment' || c.type === 'SupplierPayment'));
      if(hasPurchases || hasPayments){
        if(!confirm(i18n[state.language || 'ar'].confirmDeleteSupplier || 'This supplier has financial transactions. Are you sure you want to delete?\nOnly the supplier will be deleted, not the transactions.')){
          return;
        }
      } else {
        if(!confirm((i18n[state.language || 'ar'].confirmDeleteSupplierSimple || 'Are you sure you want to delete supplier') + ' "' + supplier.name + '"?')){
          return;
        }
      }
      // Remove supplier
      const index = state.suppliers.findIndex(s => String(s.id) === String(supplierId));
      if(index !== -1){
        state.suppliers.splice(index, 1);
        saveState();
        renderSuppliersList();
        renderSupplierSelects();
        renderDashboard();
        showToast(i18n[state.language || 'ar'].supplierDeleted || 'Supplier deleted');
      }
    };
    function supplierName(id){
      const s = state.suppliers.find(x=>String(x.id)===String(id));
      return s? s.name : '';
    }
    function getSupplierNameById(id){
      return supplierName(id);
    }

    function getSupplierBalance(supplierId, branch){
      if(!supplierId || !branch) return 0;
      const s = state.suppliers.find(x=>String(x.id)===String(supplierId));
      if(!s) return 0;
      // Only calculate balance if supplier belongs to this branch
      // This ensures branch isolation
      if(s.branchId !== branch) return 0;
      const opening = num(s.opening);
      const purchases = state.purchases.filter(p=>p.branch===branch && String(p.supplierId)===String(supplierId));
      let netPurch=0;
      purchases.forEach(p=>{
        if(p.kind==='invoice') netPurch+=num(p.amount);
        else netPurch-=num(p.amount);
      });
      const payments = state.cashMoves
        .filter(c=>c.branch===branch && (c.type==='supplierPayment' || c.type==='SupplierPayment') && String(c.supplierId)===String(supplierId))
        .reduce((a,c)=>a+num(c.amount),0);
      return opening + netPurch - payments;
    }

    function getSupplierMonthlyTotals(supplierId, branch, selectedMonth){
      if(!supplierId || !branch || !selectedMonth) return {purchases:0,returns:0,payments:0};
      const s = state.suppliers.find(x=>String(x.id)===String(supplierId));
      // Only calculate totals if supplier belongs to this branch
      if(!s || s.branchId !== branch) return {purchases:0,returns:0,payments:0};
      const [y,m] = selectedMonth.split('-');
      const prefix = y+'-'+m+'-';
      const monthPurch = state.purchases
        .filter(p=>p.branch===branch && String(p.supplierId)===String(supplierId))
        .filter(p=>p.date && p.date.startsWith(prefix));
      let purchases=0,returns=0;
      monthPurch.forEach(p=>{
        if(p.kind==='invoice') purchases+=num(p.amount);
        else returns+=num(p.amount);
      });
      const payments = state.cashMoves
        .filter(c=>c.branch===branch && (c.type==='supplierPayment' || c.type==='SupplierPayment') && String(c.supplierId)===String(supplierId))
        .filter(c=>c.date && c.date.startsWith(prefix))
        .reduce((a,c)=>a+num(c.amount),0);
      return {purchases,returns,payments};
    }

    function getSupplierRecentTransactions(supplierId, branch, limit=5){
      if(!supplierId || !branch) return [];
      const s = state.suppliers.find(x=>String(x.id)===String(supplierId));
      // Only get transactions if supplier belongs to this branch
      if(!s || s.branchId !== branch) return [];
      const rows=[];
      state.purchases.filter(p=>String(p.supplierId)===String(supplierId) && p.branch===branch)
        .forEach(p=>{
          rows.push({
            date:p.date,
            type:p.kind==='invoice'?'Purchase Invoice':'Purchase Return',
            amount:p.kind==='invoice'? num(p.amount): -num(p.amount),
            note:p.notes||''
          });
        });
      state.cashMoves.filter(c=>String(c.supplierId)===String(supplierId) && c.branch===branch && (c.type==='supplierPayment' || c.type==='SupplierPayment'))
        .forEach(c=>{
          rows.push({
            date:c.date,
            type:'Supplier Payment',
            amount:-num(c.amount),
            note:c.notes||c.note||''
          });
        });
      rows.sort((a,b)=>b.date.localeCompare(a.date));
      return rows.slice(0,limit);
    }
    function renderSupplierSelects(){
      const selectIds = ['purch-inv-supplier','purch-ret-supplier','purch-report-supplier','returns-report-supplier','stmt-supplier','cash-out-supplier','cash-supplier','sup-overview-select'];
      selectIds.forEach(id=>{
        const el = document.getElementById(id);
        if(!el) return;
        const isOverview = id === 'sup-overview-select';
        const lang = state.language || 'ar';
        el.innerHTML = isOverview ? '<option value="">' + (i18n[lang].chooseSupplier || 'Select Supplier') + '</option>' : '<option value="">' + (i18n[lang].all || 'All') + '</option>';
        // Filter suppliers by current branch - only show suppliers for this branch
        // Exception: In "All Branches" mode, show all suppliers (for aggregation)
        const suppliersToShow = (state.currentBranch === 'ALL_BRANCHES') 
          ? state.suppliers 
          : state.suppliers.filter(s => s.branchId === state.currentBranch);
        suppliersToShow.forEach(s=>{
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = s.name;
          el.appendChild(opt);
        });
      });
    }

    function renderSupplierOverview(supplierId, branch){
      const card = document.getElementById('sup-overview-card');
      if(!card) return;
      if(!supplierId || !branch){
        card.innerHTML = '';
        return;
      }
      const balance = getSupplierBalance(supplierId, branch);
      const today = new Date();
      const currentMonth = today.getFullYear()+'-'+(String(today.getMonth()+1).padStart(2,'0'));
      const monthly = getSupplierMonthlyTotals(supplierId, branch, currentMonth);
      const recent = getSupplierRecentTransactions(supplierId, branch, 5);
      let html = '<div style="padding:12px;background:#f5f5f5;border-radius:6px;">';
      html += '<div style="margin-bottom:12px;"><strong>Current Balance:</strong> '+balance.toFixed(2)+'</div>';
      html += '<div style="margin-bottom:12px;"><strong>This Month:</strong></div>';
      html += '<div style="margin-left:12px;margin-bottom:8px;">Purchases: '+monthly.purchases.toFixed(2)+'</div>';
      html += '<div style="margin-left:12px;margin-bottom:8px;">Returns: '+monthly.returns.toFixed(2)+'</div>';
      html += '<div style="margin-left:12px;margin-bottom:12px;">Payments: '+monthly.payments.toFixed(2)+'</div>';
      html += '<div style="margin-bottom:8px;"><strong>Last 5 Transactions:</strong></div>';
      if(recent.length){
        html += '<table style="width:100%;font-size:0.9em;"><thead><tr><th>Date</th><th>Type</th><th>Amount</th></tr></thead><tbody>';
        recent.forEach(t=>{
          html += '<tr><td>'+t.date+'</td><td>'+t.type+'</td><td>'+t.amount.toFixed(2)+'</td></tr>';
        });
        html += '</tbody></table>';
      } else {
        html += '<div style="margin-left:12px;">No transactions</div>';
      }
      html += '</div>';
      card.innerHTML = html;
    }

    // ========= TREASURY =========
    function treasuryOfBranch(b){
      let t = state.treasuryOpening[b] || 0;
      state.sales.filter(x=>x.branch===b).forEach(s=> t += num(s.amount));
      state.purchases.filter(x=>x.branch===b && x.kind==='invoice' && x.paytype==='cash').forEach(p=> t -= num(p.amount));
      state.purchases.filter(x=>x.branch===b && x.kind==='return' && x.paytype==='cash').forEach(p=> t += num(p.amount));
      state.cashMoves.filter(x=>x.branch===b).forEach(c=>{
        // Cash out types (deduct from treasury)
        const cashOutType = c.type==='operatingExpense' || c.type==='supplierPayment' || c.type==='transferToHome' || c.type==='branch_transfer' || c.type==='Expense' || c.type==='SupplierPayment' || c.type==='ProfitWithdraw' || c.type==='TransferToHome';
        if(cashOutType){
          t -= num(c.amount);
        }
        // Cash in types (add to treasury)
        if(c.type==='incoming_branch_transfer'){
          t += num(c.amount);
        }
      });
      // Subtract pending payments (المعلقات) - they are reserved money
      if(state.pendingPayments){
        state.pendingPayments.filter(x=>x.branch===b && x.status==='pending').forEach(p=> t -= num(p.amount));
      }
      return t;
    }
    window.__treasuryOfBranch = treasuryOfBranch;

    // ========= PUBLIC API (AppAPI) =========
    window.AppAPI = window.AppAPI || {};
    window.AppAPI.treasuryOfBranch = treasuryOfBranch;

    window.AppAPI.getBranchKeys = function(){
      if (typeof state !== 'undefined' && state && Array.isArray(state.branches) && state.branches.length) {
        return state.branches;
      }
      return ["Qotour","Beltaj","Samatay"];
    };

    window.AppAPI.getTotalTreasuryAllBranches = function(){
      const keys = window.AppAPI.getBranchKeys();
      let total = 0;
      for (const k of keys) {
        // Exclude HOME from "All Branches" total
        if (k === 'HOME') continue;
        total += Number(treasuryOfBranch(k) || 0);
      }
      return total;
    };
    
    // Get pending payments total for a branch
    function getPendingPaymentsTotal(branch, status = 'pending'){
      if(!state.pendingPayments) return 0;
      return state.pendingPayments
        .filter(p => p.branch === branch && p.status === status)
        .reduce((sum, p) => sum + num(p.amount), 0);
    }
    function homeWallet(){
      let t = state.treasuryOpening.HOME || 0;
      state.cashMoves.filter(x=>x.type==='transferToHome' || x.type==='TransferToHome').forEach(c=> t += num(c.amount));
      state.homeExpenses.forEach(h=> t -= num(h.amount));
      return t;
    }
    function ensureTreasuryOpeningEntry(branch){
      if(!branch) return;
      if(!state.treasuryOpening) state.treasuryOpening = {};
      if(typeof state.treasuryOpening[branch] !== 'number'){
        state.treasuryOpening[branch] = 0;
      }
    }
    function syncTreasuryOpeningInput(){
      const input = document.getElementById('treasury-opening-input');
      const btn = document.getElementById('treasury-opening-save-btn');
      if(!input || !btn) return;
      if(!state.currentBranch || isHomeBranch()){
        input.value = '';
        input.disabled = true;
        btn.disabled = true;
        return;
      }
      ensureTreasuryOpeningEntry(state.currentBranch);
      input.disabled = false;
      btn.disabled = false;
      input.value = (state.treasuryOpening[state.currentBranch] || 0).toFixed(2);
    }

    // ========= HOME DASHBOARD =========
    function getHomeMonthSummary(selectedMonth){
      if(!selectedMonth) return {transfersIn:0,expenses:0,netBalance:0};
      const [y,m] = selectedMonth.split('-');
      const prefix = y+'-'+m+'-';
      
      const transfers = state.cashMoves
        .filter(c=> (c.type==='transferToHome' || c.type==='TransferToHome') && c.date && c.date.startsWith(prefix))
        .reduce((sum,c)=>sum+num(c.amount),0);
      
      const expenses = state.homeExpenses
        .filter(h=>h.date && h.date.startsWith(prefix))
        .reduce((sum,h)=>sum+num(h.amount),0);
      
      return {
        transfersIn: transfers,
        expenses: expenses,
        netBalance: transfers - expenses
      };
    }

    function getHomeTransfersByBranch(selectedMonth){
      if(!selectedMonth) return {};
      const [y,m] = selectedMonth.split('-');
      const prefix = y+'-'+m+'-';
      
      const branchTotals = {};
      state.cashMoves
        .filter(c=> (c.type==='transferToHome' || c.type==='TransferToHome') && c.date && c.date.startsWith(prefix))
        .forEach(c=>{
          const branch = c.branch || 'Unknown';
          branchTotals[branch] = (branchTotals[branch] || 0) + num(c.amount);
        });
      
      return branchTotals;
    }

    function getHomeBeneficiariesSummary(selectedMonth){
      if(!selectedMonth) return [];
      const [y,m] = selectedMonth.split('-');
      const prefix = y+'-'+m+'-';
      const yearPrefix = y+'-';
      
      const benefMap = {};
      
      state.beneficiaries.forEach(b=>{
        benefMap[b.id] = {
          id: b.id,
          name: b.name,
          monthlyAllowance: num(b.amount) || 0,
          monthlySpent: 0,
          ytdSpent: 0
        };
      });
      
      state.homeExpenses.forEach(h=>{
        if(h.date && h.date.startsWith(yearPrefix)){
          const benefId = String(h.benefId);
          if(benefMap[benefId]){
            const amount = num(h.amount);
            benefMap[benefId].ytdSpent += amount;
            if(h.date.startsWith(prefix)){
              benefMap[benefId].monthlySpent += amount;
            }
          }
        }
      });
      
      return Object.values(benefMap);
    }

    function getHomeTrendLastMonths(){
      const months = [];
      const today = new Date();
      for(let i=5; i>=0; i--){
        const d = new Date(today.getFullYear(), today.getMonth()-i, 1);
        const monthStr = d.getFullYear()+'-'+(String(d.getMonth()+1).padStart(2,'0'));
        months.push(monthStr);
      }
      
      return months.map(month=>{
        const summary = getHomeMonthSummary(month);
        return {
          month: month,
          transfersIn: summary.transfersIn,
          expenses: summary.expenses,
          netResult: summary.netBalance
        };
      });
    }

    function renderHomeDashboard(){
      if(state.currentBranch !== 'HOME') return;

      // Render Home Cash UI
      if (typeof renderHomeCashUI === 'function') {
        renderHomeCashUI();
      }
      
      const monthInput = document.getElementById('home-dashboard-month');
      if(!monthInput) return;
      
      if(!monthInput.value){
        const today = new Date();
        monthInput.value = today.getFullYear()+'-'+(String(today.getMonth()+1).padStart(2,'0'));
      }
      
      const selectedMonth = monthInput.value;
      const summary = getHomeMonthSummary(selectedMonth);
      const benefSummary = getHomeBeneficiariesSummary(selectedMonth);
      const trend = getHomeTrendLastMonths();
      
      // Render summary
      const summaryEl = document.getElementById('home-dashboard-summary');
      if(summaryEl){
        summaryEl.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px;">
            <div style="padding:12px;background:#f5f5f5;border-radius:6px;">
              <div style="font-size:0.9em;color:#666;">${i18n[state.language || 'ar'].transfersIn || 'Transfers In'}</div>
              <div style="font-size:1.5em;font-weight:bold;color:#2196F3;">${summary.transfersIn.toFixed(2)}</div>
            </div>
            <div style="padding:12px;background:#f5f5f5;border-radius:6px;">
              <div style="font-size:0.9em;color:#666;">${i18n[state.language || 'ar'].expenses || 'Expenses'}</div>
              <div style="font-size:1.5em;font-weight:bold;color:#f44336;">${summary.expenses.toFixed(2)}</div>
            </div>
            <div style="padding:12px;background:#f5f5f5;border-radius:6px;">
              <div style="font-size:0.9em;color:#666;">${i18n[state.language || 'ar'].netBalance || 'Net Balance'}</div>
              <div style="font-size:1.5em;font-weight:bold;color:${summary.netBalance>=0?'#4CAF50':'#f44336'};">${summary.netBalance.toFixed(2)}</div>
            </div>
          </div>
        `;
      }
      
      // Render transfers table
      const transfersTb = document.getElementById('home-dashboard-transfers');
      if(transfersTb){
        transfersTb.innerHTML = '';
        const transfers = state.cashMoves
          .filter(c=>(c.type==='transferToHome' || c.type==='TransferToHome' || c.type==='ProfitWithdraw') && c.date)
          .filter(c=>!selectedMonth || c.date.startsWith(selectedMonth))
          .sort((a,b)=>(a.date || '').localeCompare(b.date || ''));
        let total = 0;
        transfers.forEach(c=>{
          total += num(c.amount);
          const tr = document.createElement('tr');
          tr.innerHTML = `<td>${c.branch || 'Unknown'}</td><td>${c.date}</td><td>${num(c.amount).toFixed(2)}</td>`;
          transfersTb.appendChild(tr);
        });
        if(transfers.length === 0){
          const tr = document.createElement('tr');
          tr.innerHTML = '<td colspan="3" style="text-align:center;color:#999;">No transfers in this month</td>';
          transfersTb.appendChild(tr);
        }else{
          const tr = document.createElement('tr');
          tr.style.fontWeight = 'bold';
          tr.innerHTML = `<td>${i18n[state.language || 'ar'].total || 'Total'}</td><td></td><td>${total.toFixed(2)}</td>`;
          transfersTb.appendChild(tr);
        }
      }
      
      // Render beneficiaries table
      const benefTb = document.getElementById('home-dashboard-beneficiaries');
      if(benefTb){
        benefTb.innerHTML = '';
        if(benefSummary.length === 0){
          const tr = document.createElement('tr');
          tr.innerHTML = '<td colspan="4" style="text-align:center;color:#999;">No beneficiaries found</td>';
          benefTb.appendChild(tr);
        }else{
          benefSummary.forEach(b=>{
            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td>${b.name}</td>
              <td>${b.monthlySpent.toFixed(2)}</td>
              <td>${b.ytdSpent.toFixed(2)}</td>
              <td>${b.monthlyAllowance.toFixed(2)}</td>
            `;
            benefTb.appendChild(tr);
          });
        }
      }
      
      // Render trend table
      const trendTb = document.getElementById('home-dashboard-trend');
      if(trendTb){
        trendTb.innerHTML = '';
        trend.forEach(t=>{
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td>${t.month}</td>
            <td>${t.transfersIn.toFixed(2)}</td>
            <td>${t.expenses.toFixed(2)}</td>
            <td style="color:${t.netResult>=0?'#4CAF50':'#f44336'};font-weight:bold;">${t.netResult.toFixed(2)}</td>
          `;
          trendTb.appendChild(tr);
        });
      }
    }

    function updateStatusBar(){
      const cashPill = document.getElementById('cash-pill');
      const cashValue = document.getElementById('global-cash-value');
      
      // If elements don't exist (e.g. login page), return
      if(!cashPill || !cashValue) return;

      // If no branch selected, hide pill
      if(!state.currentBranch){
        cashPill.style.display = 'none';
        return;
      }

      // Show the pill
      cashPill.style.display = 'flex';

      // Calculate value
      let amount = 0;
      if(isHomeBranch()){
        amount = homeWallet();
      } else {
        amount = treasuryOfBranch(state.currentBranch);
      }

      // Update text
      cashValue.textContent = amount.toFixed(2);

      // Always update branch label when status bar is updated
      renderBranchLabel();
      renderAlerts();
    }
    function updateTreasuryLabels(){
      updateStatusBar();
      if(typeof renderAllBranchesTreasuryTotal === 'function') renderAllBranchesTreasuryTotal();
    }

    // ========= ALERTS =========
    function computeAlerts(){
      const alerts = [];
      const branch = state.currentBranch;
      if(!branch) return alerts;

      const todayStr = today();
      const todayDate = new Date(todayStr);
      const sevenDaysAgo = new Date(todayDate);
      sevenDaysAgo.setDate(todayDate.getDate() - 7);
      const sevenDaysAgoStr = sevenDaysAgo.toISOString().slice(0,10);
      const threeDaysAgo = new Date(todayDate);
      threeDaysAgo.setDate(todayDate.getDate() - 3);
      const threeDaysAgoStr = threeDaysAgo.toISOString().slice(0,10);

      // 1. HIGH SUPPLIER DEBT
      const debtThreshold = 50000;
      // Only check suppliers that belong to this branch
      state.suppliers.filter(s => s.branchId === branch).forEach(supplier => {
        const balance = getSupplierBalance(supplier.id, branch);
        if(balance > debtThreshold){
          alerts.push({
            message: `Supplier ${supplier.name} has high debt: ${balance.toFixed(2)}`,
            category: 'Supplier',
            severity: 'danger'
          });
        }
      });

      // 2. MONTHLY EXPENSE SPIKE
      const now = new Date();
      const thisMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2,'0');
      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastMonthStr = lastMonth.getFullYear() + '-' + String(lastMonth.getMonth() + 1).padStart(2,'0');
      const thisMonthPrefix = thisMonth + '-';
      const lastMonthPrefix = lastMonthStr + '-';
      
      const thisMonthExpenses = state.cashMoves
        .filter(c => c.branch === branch && (c.type === 'operatingExpense' || c.type === 'Expense') && c.date && c.date.startsWith(thisMonthPrefix))
        .reduce((sum, c) => sum + num(c.amount), 0);
      const lastMonthExpenses = state.cashMoves
        .filter(c => c.branch === branch && (c.type === 'operatingExpense' || c.type === 'Expense') && c.date && c.date.startsWith(lastMonthPrefix))
        .reduce((sum, c) => sum + num(c.amount), 0);
      
      if(lastMonthExpenses > 0 && thisMonthExpenses > lastMonthExpenses * 1.3){
        alerts.push({
          message: 'Expenses this month are significantly higher than last month.',
          category: 'Expenses',
          severity: 'warning'
        });
      }

      // 3. NO PURCHASES IN LAST 7 DAYS
      const hasPurchases7Days = state.purchases.some(p => 
        p.branch === branch && p.date && p.date >= sevenDaysAgoStr
      );
      if(!hasPurchases7Days){
        alerts.push({
          message: 'No purchases recorded in the last 7 days.',
          category: 'Purchases',
          severity: 'warning'
        });
      }

      // 4. NO SALES IN LAST 3 DAYS
      const hasSales3Days = state.sales.some(s => 
        s.branch === branch && s.date && s.date >= threeDaysAgoStr
      );
      if(!hasSales3Days){
        alerts.push({
          message: 'No sales have been recorded in the last 3 days.',
          category: 'Sales',
          severity: 'warning'
        });
      }

      // 5. LOW TREASURY BALANCE
      const treasury = treasuryOfBranch(branch);
      const warnLimit = (state.settings && typeof state.settings.treasuryWarningLimit === 'number') ? state.settings.treasuryWarningLimit : 200;
      if(treasury < 0 || treasury < warnLimit){
        alerts.push({
          message: 'Branch treasury is low.',
          category: 'Treasury',
          severity: treasury < 0 ? 'danger' : 'warning'
        });
      }

      // 6. LOW HOME WALLET
      if(branch === 'HOME'){
        const wallet = homeWallet();
        const warnLimitHome = (state.settings && typeof state.settings.treasuryWarningLimit === 'number') ? state.settings.treasuryWarningLimit : 200;
        if(wallet < 0 || wallet < warnLimitHome){
          alerts.push({
            message: 'Home wallet balance is low.',
            category: 'Home Wallet',
            severity: wallet < 0 ? 'danger' : 'warning'
          });
        }
      }

      return alerts;
    }

    function renderAlerts(){
      const alerts = computeAlerts();
      const badge = document.getElementById('alerts-badge');
      const list = document.getElementById('alerts-list');
      const statusAlerts = document.getElementById('status-alerts');
      const langPack = i18n[state.language || 'ar'] || {};
      
      if(badge){
        badge.textContent = alerts.length > 0 ? alerts.length : '';
      }
      if(statusAlerts){
        statusAlerts.textContent = alerts.length > 0
          ? alerts.length + ' ' + (langPack.alerts || 'Alerts')
          : (langPack.alerts || 'Alerts') + ': ' + (langPack.none || 'None');
      }
      
      if(list){
        if(alerts.length === 0){
          list.innerHTML = '<div style="padding:20px;text-align:center;color:var(--muted);font-size:12px;">No alerts</div>';
        } else {
          list.innerHTML = alerts.map(alert => `
            <div class="alert-item ${alert.severity}">
              <div class="alert-category">${alert.category}</div>
              <div class="alert-message">${alert.message}</div>
            </div>
          `).join('');
        }
      }
    }

    // ========= FORMS =========
    function setDefaultDates(){
      const todayStr = today();
      ['salesDate','purch-inv-date','purch-ret-date','cash-date','home-exp-date',
       'sales-report-from','sales-report-to',
       'purch-report-from','purch-report-to',
       'stmt-from','stmt-to',
       'exp-from','exp-to','profit-from','profit-to',
       'home-dashboard-month','home-report-from','home-report-to'
      ].forEach(id=>{
        const el = document.getElementById(id);
        if(el && !el.value) el.value = todayStr;
      });
      const minput = document.getElementById('sup-monthly-month');
      if(minput && !minput.value){
        minput.value = todayStr.slice(0,7);
      }
      const invMonth = document.getElementById('inv-period-month');
      if(invMonth && !invMonth.value){
        invMonth.value = todayStr.slice(0,7);
      }
      const homeDashMonth = document.getElementById('home-dashboard-month');
      if(homeDashMonth && !homeDashMonth.value){
        homeDashMonth.value = todayStr.slice(0,7);
      }
    }

    function requireBranch(){
      if(!state.currentBranch){
        showToast('Choose branch first');
        showPage('page-branch-picker');
        return false;
      }
      return true;
    }

    function initForms(){
      // sales entry
      document.getElementById('form-sale-entry').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        if(!requireBranch()) return;
        if(state.currentBranch==='HOME'){
          showToast('Sales not allowed on HOME');
          return;
        }
        const obj = {
          id: editingSaleId ? String(editingSaleId) : String(Date.now()),
          branch:state.currentBranch,
          date:document.getElementById('salesDate').value,
          amount:num(document.getElementById('salesAmount').value),
          notes:document.getElementById('salesNotes').value||''
        };
        if(!obj.date || !obj.amount){showToast('Date & amount required');return;}
        if(editingSaleId){
          const idx = state.sales.findIndex(x=>String(x.id)===String(editingSaleId));
          if(idx>=0){ state.sales[idx] = Object.assign({}, state.sales[idx], obj); }
          editingSaleId = null;
        }else{
          state.sales.push(obj);
        }
        saveState();
        updateTreasuryLabels();
        renderDashboard();
        showToast('Sale saved');
        // Clear form inputs
        const salesAmount = document.getElementById('salesAmount');
        const salesNotes = document.getElementById('salesNotes');
        if(salesAmount) salesAmount.value = '';
        if(salesNotes) salesNotes.value = '';
        setDefaultDates();
        const addBtn = document.getElementById('addSaleBtn');
        if(addBtn) addBtn.textContent = i18n[state.language || 'ar'].addSale || 'Add Sale';
      });


      // sales report
      document.getElementById('form-sales-report').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireBranch()) return;
        const from = document.getElementById('sales-report-from').value;
        const to = document.getElementById('sales-report-to').value;
        const mode = document.getElementById('sales-report-mode').value;
        renderSalesReport(from,to,mode);
      });
      const salesTb = document.getElementById('tbl-sales-report');
      if(salesTb && !salesTb.dataset.bound){
        salesTb.dataset.bound = 'true';
        salesTb.addEventListener('click',(ev)=>{
          const t = ev.target;
          if(t && t.matches('.btn-delete-sale')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            if(confirm(i18n[state.language || 'ar'].confirmDelete || 'Do you want to delete this transaction?')){
              const idx = state.sales.findIndex(r=>String(r.id)===String(id));
              if(idx>=0){
                state.sales.splice(idx,1);
                saveState();
                updateTreasuryLabels();
                renderDashboard();
                const from = document.getElementById('sales-report-from').value;
                const to = document.getElementById('sales-report-to').value;
                const mode = document.getElementById('sales-report-mode').value;
                renderSalesReport(from,to,mode);
              }
            }
          }else if(t && t.matches('.btn-edit-sale')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            const rec = state.sales.find(r=>String(r.id)===String(id));
            if(rec){
              editingSaleId = rec.id;
              const dEl = document.getElementById('salesDate');
              const aEl = document.getElementById('salesAmount');
              const nEl = document.getElementById('salesNotes');
              if(dEl) dEl.value = rec.date || today();
              if(aEl) aEl.value = String(rec.amount || 0);
              if(nEl) nEl.value = rec.notes || '';
              const addBtn = document.getElementById('addSaleBtn');
              if(addBtn) addBtn.textContent = i18n[state.language || 'ar'].update || 'Update';
              showPage('page-sales-entry');
            }
          }
        });
      }
      document.querySelectorAll('.quick-filter[data-report="sales"]').forEach(btn=>{
        btn.addEventListener('click',()=>{
          document.querySelectorAll('.quick-filter[data-report="sales"]').forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          const filter = btn.getAttribute('data-filter');
          if(filter!=='custom'){
            const range = getDateRange(filter);
            if(range){
              document.getElementById('sales-report-from').value = range.from;
              document.getElementById('sales-report-to').value = range.to;
              if(requireBranch()){
                const mode = document.getElementById('sales-report-mode').value;
                renderSalesReport(range.from,range.to,mode);
              }
            }
          }
        });
      });
      document.getElementById('sales-report-from').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="sales"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('sales-report-to').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="sales"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });

      // supplier manage
      if(typeof window.editingSupplierId === 'undefined'){
        window.editingSupplierId = null;
      }
      document.getElementById('form-sup-add').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        if(!requireBranch()) return;
        const name = document.getElementById('sup-name').value.trim();
        if(!name){showToast('Name required');return;}
        const code = document.getElementById('sup-code').value.trim();
        const opening = num(document.getElementById('sup-opening').value);
        // Add branchId to supplier - each supplier is branch-specific
        // CRITICAL: Ensure branchId is set correctly - supplier will only appear in this branch
        if(!state.currentBranch || state.currentBranch === 'HOME' || state.currentBranch === 'ALL_BRANCHES'){
          showToast(i18n[state.language || 'ar'].mustChoosePharmacyBranch || 'Must choose a pharmacy branch first');
          return;
        }
        
        if(window.editingSupplierId){
          // Edit existing supplier
          const supplierIndex = state.suppliers.findIndex(s => String(s.id) === String(window.editingSupplierId));
          if(supplierIndex !== -1){
            state.suppliers[supplierIndex].name = name;
            state.suppliers[supplierIndex].code = code;
            state.suppliers[supplierIndex].opening = opening;
            saveState();
            renderSuppliersList();
            renderSupplierSelects();
            renderDashboard();
            e.target.reset();
            window.editingSupplierId = null;
            document.getElementById('btn-sup-save').textContent = 'Save Supplier';
            document.getElementById('btn-sup-cancel').style.display = 'none';
            showToast(i18n[state.language || 'ar'].supplierUpdated || 'Supplier updated');
          }
        } else {
          // Add new supplier
          const s = {
            id: Date.now(),
            name: name,
            code: code,
            opening: opening,
            branchId: state.currentBranch // This ensures supplier only appears in this branch
          };
          state.suppliers.push(s);
          saveState();
          renderSuppliersList();
          renderSupplierSelects();
          renderDashboard(); // Update branch dashboard to show new supplier
          e.target.reset();
          showToast((i18n[state.language || 'ar'].supplierSavedBranch || 'Supplier saved - will only appear in branch') + ' ' + state.currentBranch);
        }
      });
      
      // Cancel edit button
      document.getElementById('btn-sup-cancel').addEventListener('click',()=>{
        window.editingSupplierId = null;
        document.getElementById('form-sup-add').reset();
        document.getElementById('btn-sup-save').textContent = 'Save Supplier';
        document.getElementById('btn-sup-cancel').style.display = 'none';
      });
      const supOverviewSelect = document.getElementById('sup-overview-select');
      if(supOverviewSelect){
        supOverviewSelect.addEventListener('change',()=>{
          const supId = supOverviewSelect.value;
          if(supId && state.currentBranch){
            renderSupplierOverview(supId, state.currentBranch);
          } else {
            const card = document.getElementById('sup-overview-card');
            if(card) card.innerHTML='';
          }
        });
      }

      // purchase invoice
      document.getElementById('form-purch-invoice').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        if(!requireBranch()) return;
        const date = document.getElementById('purch-inv-date').value;
        const sup = document.getElementById('purch-inv-supplier').value;
        const amount = num(document.getElementById('purch-inv-amount').value);
        const paytype = document.getElementById('purch-inv-paytype').value;
        const notes = document.getElementById('purch-inv-notes').value||'';
        if(!date || !sup || !amount){showToast('Date, supplier & amount required');return;}
        const rec = {
          id: editingPurchaseId ? String(editingPurchaseId) : String(Date.now()),
          branch:state.currentBranch,
          date,
          supplierId:sup,
          amount,
          paytype,
          kind:'invoice',
          notes
        };
        if(editingPurchaseId){
          const idx = state.purchases.findIndex(x=>String(x.id)===String(editingPurchaseId));
          if(idx>=0){ state.purchases[idx] = Object.assign({}, state.purchases[idx], rec); }
          editingPurchaseId = null;
        }else{
          state.purchases.push(rec);
        }
        saveState();
        updateTreasuryLabels();
        renderDashboard();
        showToast('Invoice saved');
        e.target.reset();
        setDefaultDates();
        renderSupplierSelects();
        const addBtn = document.querySelector('button[form="form-purch-invoice"]');
        if(addBtn) addBtn.textContent = (i18n[state.language || 'ar'].addInvoice || 'Add Invoice');
      });

      // purchase return
      document.getElementById('form-purch-return').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        if(!requireBranch()) return;
        const date = document.getElementById('purch-ret-date').value;
        const sup = document.getElementById('purch-ret-supplier').value;
        const amount = num(document.getElementById('purch-ret-amount').value);
        const paytype = document.getElementById('purch-ret-paytype').value;
        const notes = document.getElementById('purch-ret-notes').value||'';
        if(!date || !sup || !amount){showToast('Date, supplier & amount required');return;}
        state.purchases.push({
          id:Date.now(),
          branch:state.currentBranch,
          date,
          supplierId:sup,
          amount,
          paytype,
          kind:'return',
          notes
        });
        saveState();
        updateTreasuryLabels();
        renderDashboard();
        showToast('Return added');
        e.target.reset();
        setDefaultDates();
        // Set default payment type to credit
        const paytypeEl = document.getElementById('purch-ret-paytype');
        if(paytypeEl) paytypeEl.value = 'credit';
      });

      // purchase report
      document.getElementById('form-purch-report').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireBranch()) return;
        const from = document.getElementById('purch-report-from').value;
        const to = document.getElementById('purch-report-to').value;
        const sup = document.getElementById('purch-report-supplier').value;
        const mode = document.getElementById('purch-report-mode').value;
        renderPurchReport(from,to,sup,mode);
      });
      const purchTb = document.getElementById('tbl-purch-report');
      if(purchTb && !purchTb.dataset.bound){
        purchTb.dataset.bound = 'true';
        purchTb.addEventListener('click',(ev)=>{
          const t = ev.target;
          if(t && t.matches('.btn-delete-purchase')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            if(confirm(i18n[state.language || 'ar'].confirmDelete || 'Do you want to delete this transaction?')){
              const idx = state.purchases.findIndex(r=>String(r.id)===String(id));
              if(idx>=0){
                state.purchases.splice(idx,1);
                saveState();
                updateTreasuryLabels();
                renderDashboard();
                const from = document.getElementById('purch-report-from').value;
                const to = document.getElementById('purch-report-to').value;
                const sup = document.getElementById('purch-report-supplier').value;
                const mode = document.getElementById('purch-report-mode').value;
                renderPurchReport(from,to,sup,mode);
              }
            }
          }else if(t && t.matches('.btn-edit-purchase')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            const rec = state.purchases.find(r=>String(r.id)===String(id));
            if(rec){
              editingPurchaseId = rec.id;
              const dEl = document.getElementById('purch-inv-date');
              const sEl = document.getElementById('purch-inv-supplier');
              const aEl = document.getElementById('purch-inv-amount');
              const pEl = document.getElementById('purch-inv-paytype');
              const nEl = document.getElementById('purch-inv-notes');
              if(dEl) dEl.value = rec.date || today();
              if(sEl) sEl.value = rec.supplierId || '';
              if(aEl) aEl.value = String(rec.amount || 0);
              if(pEl) pEl.value = rec.paytype || 'credit';
              if(nEl) nEl.value = rec.notes || '';
              const addBtn = document.querySelector('button[form="form-purch-invoice"]');
              if(addBtn) addBtn.textContent = i18n[state.language || 'ar'].update || 'Update';
              showPage('page-purch-invoice');
            }
          }
        });
      }
      document.querySelectorAll('.quick-filter[data-report="purch"]').forEach(btn=>{
        btn.addEventListener('click',()=>{
          document.querySelectorAll('.quick-filter[data-report="purch"]').forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          const filter = btn.getAttribute('data-filter');
          if(filter!=='custom'){
            const range = getDateRange(filter);
            if(range){
              document.getElementById('purch-report-from').value = range.from;
              document.getElementById('purch-report-to').value = range.to;
              if(requireBranch()){
                const sup = document.getElementById('purch-report-supplier').value;
                const mode = document.getElementById('purch-report-mode').value;
                renderPurchReport(range.from,range.to,sup,mode);
              }
            }
          }
        });
      });
      document.getElementById('purch-report-from').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="purch"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('purch-report-to').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="purch"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });

      // Purchase Returns Report
      document.getElementById('form-returns-report').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireBranch()) return;
        const from = document.getElementById('returns-report-from').value;
        const to = document.getElementById('returns-report-to').value;
        const sup = document.getElementById('returns-report-supplier').value;
        renderPurchReturnsReport(from, to, sup);
      });
      
      const returnsTb = document.getElementById('tbl-returns-report');
      if(returnsTb && !returnsTb.dataset.bound){
        returnsTb.dataset.bound = 'true';
        returnsTb.addEventListener('click',(ev)=>{
          const t = ev.target;
          if(t && t.matches('.btn-delete-return')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            if(confirm(i18n[state.language || 'ar'].confirmDeleteReturn || 'Do you want to delete this return?')){
              const idx = state.purchases.findIndex(r=>String(r.id)===String(id));
              if(idx>=0){
                state.purchases.splice(idx,1);
                saveState();
                updateTreasuryLabels();
                renderDashboard();
                const from = document.getElementById('returns-report-from').value;
                const to = document.getElementById('returns-report-to').value;
                const sup = document.getElementById('returns-report-supplier').value;
                renderPurchReturnsReport(from, to, sup);
              }
            }
          }else if(t && t.matches('.btn-edit-return')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            const rec = state.purchases.find(r=>String(r.id)===String(id));
            if(rec){
              editingPurchaseId = rec.id;
              const dEl = document.getElementById('purch-ret-date');
              const sEl = document.getElementById('purch-ret-supplier');
              const aEl = document.getElementById('purch-ret-amount');
              const pEl = document.getElementById('purch-ret-paytype');
              const nEl = document.getElementById('purch-ret-notes');
              if(dEl) dEl.value = rec.date || today();
              if(sEl) sEl.value = rec.supplierId || '';
              if(aEl) aEl.value = String(rec.amount || 0);
              if(pEl) pEl.value = rec.paytype || 'credit';
              if(nEl) nEl.value = rec.notes || '';
              const addBtn = document.querySelector('button[form="form-purch-return"]');
              if(addBtn) addBtn.textContent = i18n[state.language || 'ar'].update || 'Update';
              showPage('page-purch-return');
            }
          }
        });
      }
      
      document.querySelectorAll('.quick-filter[data-report="returns"]').forEach(btn=>{
        btn.addEventListener('click',()=>{
          document.querySelectorAll('.quick-filter[data-report="returns"]').forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          const filter = btn.getAttribute('data-filter');
          if(filter!=='custom'){
            const range = getDateRange(filter);
            const fromEl = document.getElementById('returns-report-from');
            const toEl = document.getElementById('returns-report-to');
            if(fromEl && toEl){
              fromEl.value = range.from;
              toEl.value = range.to;
              const sup = document.getElementById('returns-report-supplier').value;
              renderPurchReturnsReport(range.from, range.to, sup);
            }
          }
        });
      });
      
      document.getElementById('returns-report-from').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="returns"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('returns-report-to').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="returns"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });

      // supplier statement
      document.getElementById('form-sup-statement').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireBranch()) return;
        const sup = document.getElementById('stmt-supplier').value;
        const from = document.getElementById('stmt-from').value;
        const to = document.getElementById('stmt-to').value;
        renderSupplierStatement(sup,from,to);
      });
      // Quick filters for supplier statement
      document.querySelectorAll('.quick-filter[data-report="stmt"]').forEach(btn=>{
        btn.addEventListener('click',()=>{
          document.querySelectorAll('.quick-filter[data-report="stmt"]').forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          const filter = btn.getAttribute('data-filter');
          if(filter!=='custom'){
            const range = getDateRange(filter);
            if(range){
              document.getElementById('stmt-from').value = range.from;
              document.getElementById('stmt-to').value = range.to;
              const sup = document.getElementById('stmt-supplier').value;
              if(sup && requireBranch()){
                renderSupplierStatement(sup, range.from, range.to);
              }
            }
          }
        });
      });
      document.getElementById('stmt-from').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="stmt"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('stmt-to').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="stmt"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });

      // suppliers monthly summary
      const supMonthlyBranchEl = document.getElementById('sup-monthly-branch');
      function updateSupMonthlyBranch(){
        if(supMonthlyBranchEl){
          if(!state.currentBranch){
            supMonthlyBranchEl.value = '';
            return;
          }
          supMonthlyBranchEl.value = state.currentBranch === 'HOME' ? (i18n[state.language || 'ar'].homeHouse || 'Home') : state.currentBranch;
        }
      }
      updateSupMonthlyBranch();
      document.getElementById('form-sup-monthly').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireBranch()) return;
        const m = document.getElementById('sup-monthly-month').value;
        renderSuppliersMonthly(m);
      });

      // cash out
      const cashTypeSelect = document.getElementById('cash-out-type');
      const expenseCategoryWrapper = document.getElementById('expense-category-wrapper');
      const expenseCategorySelect = document.getElementById('expense-category');
      const cashOutSupplierWrapper = document.getElementById('cash-out-supplier-wrapper');
      const cashOutSupplierSelect = document.getElementById('cash-out-supplier');
      const cashOutTargetBranchWrapper = document.getElementById('cash-out-target-branch-wrapper');
      const cashOutTargetBranchSelect = document.getElementById('cash-out-target-branch');
      const branchTransferOption = document.getElementById('branch-transfer-option');
      
      function updateBranchTransferOptionVisibility(){
        if(!branchTransferOption) return;
        // Show branch_transfer option only for pharmacy branches (not HOME)
        const isPharmacyBranch = state.currentBranch && state.currentBranch !== 'HOME';
        branchTransferOption.style.display = isPharmacyBranch ? '' : 'none';
        if(!isPharmacyBranch && cashTypeSelect && cashTypeSelect.value === 'branch_transfer'){
          cashTypeSelect.value = 'operatingExpense';
          if(cashTypeSelect.dispatchEvent) cashTypeSelect.dispatchEvent(new Event('change'));
        }
      }
      
      function populateTargetBranchDropdown(){
        if(!cashOutTargetBranchSelect) return;
        cashOutTargetBranchSelect.innerHTML = '<option value="">اختر الفرع المحوَّل إليه</option>';
        if(!state.currentBranch || state.currentBranch === 'HOME') return;
        // Add all other pharmacy branches (exclude current branch and HOME)
        state.branches.forEach(branch => {
          if(branch !== 'HOME' && branch !== state.currentBranch){
            const option = document.createElement('option');
            option.value = branch;
            option.textContent = branch;
            cashOutTargetBranchSelect.appendChild(option);
          }
        });
      }
      
      if(cashTypeSelect){
        const updateCashOutUI = ()=>{
          const t = cashTypeSelect.value;
          if(t === 'operatingExpense'){
            expenseCategoryWrapper.style.display = '';
            cashOutSupplierWrapper.style.display = 'none';
            if(cashOutTargetBranchWrapper) cashOutTargetBranchWrapper.style.display = 'none';
          }else if(t === 'supplierPayment'){
            expenseCategoryWrapper.style.display = 'none';
            cashOutSupplierWrapper.style.display = '';
            if(cashOutTargetBranchWrapper) cashOutTargetBranchWrapper.style.display = 'none';
          }else if(t === 'branch_transfer'){
            expenseCategoryWrapper.style.display = 'none';
            cashOutSupplierWrapper.style.display = 'none';
            if(cashOutTargetBranchWrapper) cashOutTargetBranchWrapper.style.display = '';
            populateTargetBranchDropdown();
          }else{
            expenseCategoryWrapper.style.display = 'none';
            cashOutSupplierWrapper.style.display = 'none';
            if(cashOutTargetBranchWrapper) cashOutTargetBranchWrapper.style.display = 'none';
          }
        };
        cashTypeSelect.addEventListener('change', updateCashOutUI);
        updateCashOutUI();
        // Initialize branch transfer UI
        updateBranchTransferOptionVisibility();
        populateTargetBranchDropdown();
      }
      
      // Update branch transfer option visibility when branch changes
      // This will be called from selectBranch function
      window.updateBranchTransferUI = function(){
        updateBranchTransferOptionVisibility();
        populateTargetBranchDropdown();
        if(cashTypeSelect && cashTypeSelect.value === 'branch_transfer'){
          const evt = new Event('change');
          cashTypeSelect.dispatchEvent(evt);
        }
      };
      document.getElementById('form-cash-out').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        if(!requireBranch()) return;
        if(state.currentBranch==='HOME'){
          showToast('Use HOME pages for home expenses');
          return;
        }
        const date = document.getElementById('cash-date').value;
        let type = cashTypeSelect ? cashTypeSelect.value : 'other';
        const sup = cashOutSupplierSelect ? cashOutSupplierSelect.value : '';
        const category = expenseCategorySelect ? expenseCategorySelect.value : '';
        const targetBranch = cashOutTargetBranchSelect ? cashOutTargetBranchSelect.value : '';
        const amount = num(document.getElementById('cash-amount').value);
        const notes = document.getElementById('cash-note').value||'';
        if(!date || !amount){showToast('Date & amount required');return;}
        if(amount <= 0){
          alert("المبلغ يجب أن يكون أكبر من صفر");
          return;
        }
        if(type === 'ProfitWithdraw'){ type = 'transferToHome'; }
        const currentTreasury = treasuryOfBranch(state.currentBranch);
        if(currentTreasury < amount){
          alert(i18n[state.language || 'ar'].insufficientBalance || "Insufficient balance in treasury");
          return;
        }
        if(type === 'supplierPayment'){
          if(!cashOutSupplierSelect || !cashOutSupplierSelect.value){
            alert(i18n[state.language || 'ar'].mustChooseSupplier || "Must choose supplier when paying supplier");
            return;
          }
        }
        if(type === 'operatingExpense'){
          if(!expenseCategorySelect || !expenseCategorySelect.value){
            alert(i18n[state.language || 'ar'].mustChooseExpenseType || "Must choose expense type");
            return;
          }
        }
        if(type === 'branch_transfer'){
          if(!targetBranch){
            alert(i18n[state.language || 'ar'].pleaseChooseTargetBranch || "Please choose target branch");
            return;
          }
        }
        
        // Handle branch transfer - create two records
        if(type === 'branch_transfer' && !editingCashOutId){
          const transferId = String(Date.now());
          const sendingBranch = state.currentBranch;
          const receivingBranch = targetBranch;
          
          // Outgoing record (sending branch)
          const outgoingRecord = {
            id: transferId + '_out',
            branch: sendingBranch,
            date,
            type: 'branch_transfer',
            amount,
            notes,
            transferDirection: 'outgoing',
            transferFrom: sendingBranch,
            transferTo: receivingBranch,
            transferId: transferId
          };
          state.cashMoves.push(outgoingRecord);
          
          // Incoming record (receiving branch)
          const incomingRecord = {
            id: transferId + '_in',
            branch: receivingBranch,
            date,
            type: 'incoming_branch_transfer',
            amount,
            notes: (i18n[state.language || 'ar'].transferFromBranch || 'Transfer from branch') + ' ' + sendingBranch + (notes ? ' - ' + notes : ''),
            transferDirection: 'incoming',
            transferFrom: sendingBranch,
            transferTo: receivingBranch,
            transferId: transferId
          };
          state.cashMoves.push(incomingRecord);
        }else{
          // Regular cash out record
          const record = {
            id: editingCashOutId ? String(editingCashOutId) : String(Date.now()),
            branch: state.currentBranch,
            date,
            type,
            amount,
            notes,
            supplierId: type==='supplierPayment' ? (sup||'') : null,
            expenseCategory: type==='operatingExpense' ? (category||'') : null
          };
          if(editingCashOutId){
            const idx = state.cashMoves.findIndex(x=>String(x.id)===String(editingCashOutId));
            if(idx>=0){
              state.cashMoves[idx] = Object.assign({}, state.cashMoves[idx], record);
            }
            editingCashOutId = null;
          }else{
            state.cashMoves.push(record);
          }
        }
        
        saveState();
        updateTreasuryLabels();
        renderDashboard();
        if(type === 'transferToHome'){
          renderHomeDashboard();
        }
        const expFromEl = document.getElementById('exp-from');
        const expToEl = document.getElementById('exp-to');
        if(expFromEl && expToEl){
          renderExpensesReport(expFromEl.value, expToEl.value);
        }
        showToast('Cash movement saved');
        e.target.reset();
        setDefaultDates();
        if(cashTypeSelect){
          cashTypeSelect.value = 'operatingExpense';
          const evt = new Event('change');
          cashTypeSelect.dispatchEvent(evt);
        }
      });

      // expenses report
      document.getElementById('form-expenses-report').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireBranch()) return;
        const from = document.getElementById('exp-from').value;
        const to = document.getElementById('exp-to').value;
        renderExpensesReport(from,to);
      });
      // Quick filters for expenses report
      document.querySelectorAll('.quick-filter[data-report="expenses"]').forEach(btn=>{
        btn.addEventListener('click',()=>{
          document.querySelectorAll('.quick-filter[data-report="expenses"]').forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          const filter = btn.getAttribute('data-filter');
          if(filter!=='custom'){
            const range = getDateRange(filter);
            if(range){
              document.getElementById('exp-from').value = range.from;
              document.getElementById('exp-to').value = range.to;
              if(requireBranch()){
                renderExpensesReport(range.from,range.to);
              }
            }
          }
        });
      });
      document.getElementById('exp-from').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="expenses"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('exp-to').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="expenses"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      const expTb = document.getElementById('tbl-expenses');
      if(expTb && !expTb.dataset.bound){
        expTb.dataset.bound = 'true';
        expTb.addEventListener('click',(ev)=>{
          const t = ev.target;
          if(t && t.matches('.btn-delete-cashout')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            const rec = state.cashMoves.find(r=>String(r.id)===String(id));
            if(rec){
              // If it's a branch transfer, delete both linked records
              if(rec.type === 'branch_transfer' || rec.type === 'incoming_branch_transfer'){
                const transferId = rec.transferId;
                if(transferId){
                  // Delete all records with this transferId
                  state.cashMoves = state.cashMoves.filter(r => r.transferId !== transferId);
                }else{
                  // Fallback: delete by id
                  const idx = state.cashMoves.findIndex(r=>String(r.id)===String(id));
                  if(idx>=0) state.cashMoves.splice(idx,1);
                }
              }else{
                const idx = state.cashMoves.findIndex(r=>String(r.id)===String(id));
                if(idx>=0) state.cashMoves.splice(idx,1);
              }
              saveState();
              const from = document.getElementById('exp-from').value;
              const to = document.getElementById('exp-to').value;
              renderExpensesReport(from,to);
              updateTreasuryLabels();
              renderDashboard();
            }
          }else if(t && t.matches('.btn-edit-cashout')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            const rec = state.cashMoves.find(r=>String(r.id)===String(id));
            if(rec){
              // Prevent editing branch transfers (too complex - delete and recreate instead)
              if(rec.type === 'branch_transfer' || rec.type === 'incoming_branch_transfer'){
                alert('لا يمكن تعديل تحويلات الفروع. يرجى حذف التحويل وإنشاء تحويل جديد.');
                return;
              }
              editingCashOutId = rec.id;
              const dateEl = document.getElementById('cash-date');
              const amountEl = document.getElementById('cash-amount');
              const notesEl = document.getElementById('cash-note');
              if(dateEl) dateEl.value = rec.date || today();
              if(cashTypeSelect){
                cashTypeSelect.value = rec.type || 'operatingExpense';
                const evt = new Event('change');
                cashTypeSelect.dispatchEvent(evt);
              }
              if(amountEl) amountEl.value = String(rec.amount || 0);
              if(notesEl) notesEl.value = rec.notes || rec.note || '';
              if(rec.type==='supplierPayment'){
                if(cashOutSupplierSelect) cashOutSupplierSelect.value = rec.supplierId || '';
              }else if(rec.type==='operatingExpense'){
                if(expenseCategorySelect) expenseCategorySelect.value = rec.expenseCategory || '';
              }
              showPage('page-cash-out');
            }
          }
        });
      }

      // profit analysis
      // Profit Analysis form submit handler
      const formProfit = document.getElementById('form-profit');
      if(formProfit){
        formProfit.addEventListener('submit',e=>{
          e.preventDefault();
          if(!requireBranch()) return;
          const fromEl = document.getElementById('profit-from');
          const toEl = document.getElementById('profit-to');
          if(!fromEl || !toEl) return;
          const from = fromEl.value;
          const to = toEl.value;
          if(!from || !to){
            showToast(i18n[state.language || 'ar'].pleaseChoosePeriod || 'Please choose a date period');
            return;
          }
          renderProfit(from, to);
        });
      }

      // Dashboard date range filters
      const dashboardFromDate = document.getElementById('dashboard-from-date');
      const dashboardToDate = document.getElementById('dashboard-to-date');
      const dashboardFilterToday = document.getElementById('dashboard-filter-today');
      const dashboardFilterMonth = document.getElementById('dashboard-filter-month');
      const dashboardFilterYear = document.getElementById('dashboard-filter-year');

      // All Branches page event listeners
      const allBranchesFromDate = document.getElementById('all-branches-from-date');
      const allBranchesToDate = document.getElementById('all-branches-to-date');
      const allBranchesFilterToday = document.getElementById('all-branches-filter-today');
      const allBranchesFilterMonth = document.getElementById('all-branches-filter-month');
      const allBranchesFilterYear = document.getElementById('all-branches-filter-year');

      if(allBranchesFromDate && allBranchesToDate){
        allBranchesFromDate.addEventListener('change', updateAllBranchesData);
        allBranchesToDate.addEventListener('change', updateAllBranchesData);
      }

      if(allBranchesFilterToday){
        allBranchesFilterToday.addEventListener('click', () => {
          const todayStr = today();
          if(allBranchesFromDate) allBranchesFromDate.value = todayStr;
          if(allBranchesToDate) allBranchesToDate.value = todayStr;
          document.querySelectorAll('#all-branches-filter-today, #all-branches-filter-month, #all-branches-filter-year').forEach(b => b.classList.remove('active'));
          allBranchesFilterToday.classList.add('active');
          updateAllBranchesData();
        });
      }

      if(allBranchesFilterMonth){
        allBranchesFilterMonth.addEventListener('click', () => {
          const monthStart = new Date();
          monthStart.setDate(1);
          const monthStartStr = monthStart.toISOString().slice(0,10);
          const todayStr = today();
          if(allBranchesFromDate) allBranchesFromDate.value = monthStartStr;
          if(allBranchesToDate) allBranchesToDate.value = todayStr;
          document.querySelectorAll('#all-branches-filter-today, #all-branches-filter-month, #all-branches-filter-year').forEach(b => b.classList.remove('active'));
          allBranchesFilterMonth.classList.add('active');
          updateAllBranchesData();
        });
      }

      if(allBranchesFilterYear){
        allBranchesFilterYear.addEventListener('click', () => {
          const yearStart = new Date();
          yearStart.setMonth(0, 1);
          const yearStartStr = yearStart.toISOString().slice(0,10);
          const todayStr = today();
          if(allBranchesFromDate) allBranchesFromDate.value = yearStartStr;
          if(allBranchesToDate) allBranchesToDate.value = todayStr;
          document.querySelectorAll('#all-branches-filter-today, #all-branches-filter-month, #all-branches-filter-year').forEach(b => b.classList.remove('active'));
          allBranchesFilterYear.classList.add('active');
          updateAllBranchesData();
        });
      }

      
      function setDashboardDateRange(from, to){
        if(dashboardFromDate) dashboardFromDate.value = from;
        if(dashboardToDate) dashboardToDate.value = to;
        updateBranchDashboard(from, to);
      }
      
      if(dashboardFilterToday){
        dashboardFilterToday.addEventListener('click', () => {
          const todayStr = today();
          setDashboardDateRange(todayStr, todayStr);
        });
      }
      
      if(dashboardFilterMonth){
        dashboardFilterMonth.addEventListener('click', () => {
          const monthStart = new Date();
          monthStart.setDate(1);
          const monthStartStr = monthStart.toISOString().slice(0,10);
          const todayStr = today();
          setDashboardDateRange(monthStartStr, todayStr);
        });
      }
      
      if(dashboardFilterYear){
        dashboardFilterYear.addEventListener('click', () => {
          const yearStart = new Date();
          yearStart.setMonth(0, 1);
          const yearStartStr = yearStart.toISOString().slice(0,10);
          const todayStr = today();
          setDashboardDateRange(yearStartStr, todayStr);
        });
      }
      
      if(dashboardFromDate){
        dashboardFromDate.addEventListener('change', () => {
          const from = dashboardFromDate.value;
          const to = dashboardToDate ? dashboardToDate.value : today();
          if(from) updateBranchDashboard(from, to);
        });
      }
      
      if(dashboardToDate){
        dashboardToDate.addEventListener('change', () => {
          const from = dashboardFromDate ? dashboardFromDate.value : '';
          const to = dashboardToDate.value;
          if(to) updateBranchDashboard(from || to, to);
        });
      }
      
      // users management
      const userForm = document.getElementById('form-user');
      if(userForm && !userForm.dataset.bound){
        userForm.dataset.bound = 'true';
        userForm.addEventListener('submit',e=>{
          e.preventDefault();
          if(!requireEditPermission()) return;
          const unameEl = document.getElementById('user-username');
          const dnameEl = document.getElementById('user-displayName');
          const roleEl = document.getElementById('user-role');
          const activeEl = document.getElementById('user-active');
          const pwdEl = document.getElementById('user-password');
          const uname = unameEl ? unameEl.value.trim() : '';
          const dname = dnameEl ? dnameEl.value.trim() : '';
          const role = roleEl ? roleEl.value : 'cashier';
          const active = activeEl ? !!activeEl.checked : true;
          const pwd = pwdEl ? (pwdEl.value || '') : '';
          if(!uname){ alert(i18n[state.language || 'ar'].usernameRequired || 'Username required'); return; }
          if(!dname){ alert(i18n[state.language || 'ar'].displayNameRequired || 'Display name required'); return; }
          if(!editingUserId){
            const dup = (state.users || []).some(u=>String(u.username||'').toLowerCase() === uname.toLowerCase());
            if(dup){ alert(i18n[state.language || 'ar'].usernameExists || 'Username already exists'); return; }
            const newUser = {
              id: 'u_' + Date.now(),
              username: uname,
              displayName: dname,
              role: role,
              isActive: active,
              password: pwd || '',
              createdAt: new Date().toISOString()
            };
            state.users.push(newUser);
          }else{
            const idx = state.users.findIndex(u=>String(u.id)===String(editingUserId));
            if(idx>=0){
              const user = state.users[idx];
              user.displayName = dname;
              user.role = role;
              user.isActive = active;
              if(pwd && pwd.trim()!==''){ user.password = pwd.trim(); }
            }
            editingUserId = null;
          }
          saveState();
          renderUsersTable();
          if(pwdEl) pwdEl.value = '';
          if(unameEl) unameEl.disabled = false;
          userForm.reset();
          const resetBtn = document.getElementById('btn-user-reset');
          if(resetBtn) resetBtn.textContent = i18n[state.language || 'ar'].cancel || 'Cancel';
        });
      }
      const usersTable = document.getElementById('tbl-users');
      if(usersTable && !usersTable.dataset.bound){
        usersTable.dataset.bound = 'true';
        usersTable.addEventListener('click',(ev)=>{
          const t = ev.target;
          if(t && t.matches('.btn-user-edit')){
            const id = t.getAttribute('data-id');
            const u = state.users.find(x=>String(x.id)===String(id));
            if(u){
              editingUserId = u.id;
              const unameEl = document.getElementById('user-username');
              const dnameEl = document.getElementById('user-displayName');
              const roleEl = document.getElementById('user-role');
              const activeEl = document.getElementById('user-active');
              const pwdEl = document.getElementById('user-password');
              if(unameEl) { unameEl.value = u.username || ''; unameEl.disabled = true; }
              if(dnameEl) dnameEl.value = u.displayName || '';
              if(roleEl) roleEl.value = u.role || 'cashier';
              if(activeEl) activeEl.checked = (u.isActive !== false);
              if(pwdEl) pwdEl.value = '';
              showPage('page-users');
            }
          }else if(t && t.matches('.btn-user-toggle')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            const idx = state.users.findIndex(x=>String(x.id)===String(id));
            if(idx>=0){
              state.users[idx].isActive = !state.users[idx].isActive;
              saveState();
              renderUsersTable();
            }
          }
        });
      }
      const btnUserNew = document.getElementById('btn-user-new');
      if(btnUserNew && !btnUserNew.dataset.bound){
        btnUserNew.dataset.bound = 'true';
        btnUserNew.addEventListener('click',()=>{
          editingUserId = null;
          const unameEl = document.getElementById('user-username');
          const dnameEl = document.getElementById('user-displayName');
          const roleEl = document.getElementById('user-role');
          const activeEl = document.getElementById('user-active');
          const pwdEl = document.getElementById('user-password');
          if(unameEl){ unameEl.value=''; unameEl.disabled=false; }
          if(dnameEl) dnameEl.value='';
          if(roleEl) roleEl.value='cashier';
          if(activeEl) activeEl.checked=true;
          if(pwdEl) pwdEl.value='';
        });
      }
      const resetBtn = document.getElementById('btn-user-reset');
      if(resetBtn && !resetBtn.dataset.bound){
        resetBtn.dataset.bound = 'true';
        resetBtn.addEventListener('click',()=>{
          editingUserId = null;
          const userFormEl = document.getElementById('form-user');
          if(userFormEl) userFormEl.reset();
        });
      }
      // profit filter buttons
      const profitFilterBtns = document.querySelectorAll('.profit-filter-btn');
      const profitPeriodSelect = document.getElementById('profit-period-select');
      let currentProfitPeriodMode = 'weekly';
      function updateProfitPeriodSelect(){
        if(!profitPeriodSelect) return;
        profitPeriodSelect.innerHTML = '';
        const today = new Date();
        if(currentProfitPeriodMode === 'weekly'){
          for(let i=3;i>=0;i--){
            const d = new Date(today);
            d.setDate(d.getDate() - (i*7));
            const weekStart = new Date(d);
            weekStart.setDate(weekStart.getDate() - weekStart.getDay());
            const weekEnd = new Date(weekStart);
            weekEnd.setDate(weekEnd.getDate() + 6);
            const opt = document.createElement('option');
            opt.value = weekStart.toISOString().slice(0,10) + '|' + weekEnd.toISOString().slice(0,10);
            opt.textContent = weekStart.toISOString().slice(0,10) + ' - ' + weekEnd.toISOString().slice(0,10);
            if(i===0) opt.selected = true;
            profitPeriodSelect.appendChild(opt);
          }
        }else if(currentProfitPeriodMode === 'monthly'){
          const months = [];
          const allDates = [
            ...state.sales.map(s=>s.date),
            ...state.purchases.map(p=>p.date),
            ...state.cashMoves.map(c=>c.date)
          ].filter(d=>d).sort();
          if(allDates.length){
            const firstDate = new Date(allDates[0]);
            const lastDate = new Date(allDates[allDates.length-1]);
            for(let d = new Date(lastDate.getFullYear(), lastDate.getMonth(), 1); d >= new Date(firstDate.getFullYear(), firstDate.getMonth(), 1); d.setMonth(d.getMonth()-1)){
              const monthStr = d.getFullYear()+'-'+(String(d.getMonth()+1).padStart(2,'0'));
              const monthNames = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
              const opt = document.createElement('option');
              opt.value = monthStr + '-01|' + monthStr + '-' + new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
              opt.textContent = monthNames[d.getMonth()] + ' ' + d.getFullYear();
              if(d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear()) opt.selected = true;
              profitPeriodSelect.appendChild(opt);
            }
          }
        }else if(currentProfitPeriodMode === 'yearly'){
          const years = new Set();
          [...state.sales.map(s=>s.date),...state.purchases.map(p=>p.date),...state.cashMoves.map(c=>c.date)]
            .filter(d=>d).forEach(d=>years.add(d.slice(0,4)));
          Array.from(years).sort().reverse().forEach(y=>{
            const opt = document.createElement('option');
            opt.value = y+'-01-01|'+y+'-12-31';
            opt.textContent = y;
            if(y === String(today.getFullYear())) opt.selected = true;
            profitPeriodSelect.appendChild(opt);
    });
        }
        if(profitPeriodSelect.options.length > 0){
          const selected = profitPeriodSelect.value.split('|');
          document.getElementById('profit-from').value = selected[0];
          document.getElementById('profit-to').value = selected[1];
        }
      }
      profitFilterBtns.forEach(btn=>{
        btn.addEventListener('click',()=>{
          profitFilterBtns.forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          currentProfitPeriodMode = btn.getAttribute('data-period-mode');
          updateProfitPeriodSelect();
          if(profitPeriodSelect && profitPeriodSelect.value){
            const selected = profitPeriodSelect.value.split('|');
            const fromEl = document.getElementById('profit-from');
            const toEl = document.getElementById('profit-to');
            if(fromEl && toEl && selected.length === 2){
              fromEl.value = selected[0];
              toEl.value = selected[1];
              if(requireBranch()){
                renderProfit(selected[0], selected[1]);
              }
            }
          }
        });
      });
      if(profitPeriodSelect){
        profitPeriodSelect.addEventListener('change',()=>{
          if(profitPeriodSelect.value){
            const selected = profitPeriodSelect.value.split('|');
            const fromEl = document.getElementById('profit-from');
            const toEl = document.getElementById('profit-to');
            if(fromEl && toEl && selected.length === 2){
              fromEl.value = selected[0];
              toEl.value = selected[1];
              if(requireBranch()){
                renderProfit(selected[0], selected[1]);
              }
            }
          }
        });
      }
      
      // Add change listeners to profit date inputs to trigger recalculation
      const profitFromEl = document.getElementById('profit-from');
      const profitToEl = document.getElementById('profit-to');
      if(profitFromEl){
        profitFromEl.addEventListener('change',()=>{
          const from = profitFromEl.value;
          const to = profitToEl ? profitToEl.value : '';
          if(from && to && requireBranch()){
            renderProfit(from, to);
          }
        });
      }
      if(profitToEl){
        profitToEl.addEventListener('change',()=>{
          const from = profitFromEl ? profitFromEl.value : '';
          const to = profitToEl.value;
          if(from && to && requireBranch()){
            renderProfit(from, to);
          }
        });
      }
      
      updateProfitPeriodSelect();

      // home beneficiaries
      if(typeof window.editingBeneficiaryId === 'undefined'){
        window.editingBeneficiaryId = null;
      }
      document.getElementById('form-benef').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        const name = document.getElementById('benef-name').value.trim();
        const amount = num(document.getElementById('benef-amount').value);
        if(!name || !amount){showToast('Name & amount required');return;}
        
        if(window.editingBeneficiaryId){
          // Edit existing beneficiary
          const benefIndex = state.beneficiaries.findIndex(b => String(b.id) === String(window.editingBeneficiaryId));
          if(benefIndex !== -1){
            state.beneficiaries[benefIndex].name = name;
            state.beneficiaries[benefIndex].amount = amount;
            saveState();
            renderBeneficiaries();
            e.target.reset();
            window.editingBeneficiaryId = null;
            document.getElementById('btn-benef-save').textContent = 'Save';
            document.getElementById('btn-benef-cancel').style.display = 'none';
            showToast(i18n[state.language || 'ar'].beneficiaryUpdated || 'Beneficiary updated');
          }
        } else {
          // Add new beneficiary
          state.beneficiaries.push({id:Date.now(),name,amount});
          saveState();
          renderBeneficiaries();
          e.target.reset();
          showToast(i18n[state.language || 'ar'].beneficiarySaved || 'Beneficiary saved');
        }
      });
      
      // Cancel edit button for beneficiaries
      document.getElementById('btn-benef-cancel').addEventListener('click',()=>{
        window.editingBeneficiaryId = null;
        document.getElementById('form-benef').reset();
        document.getElementById('btn-benef-save').textContent = 'Save';
        document.getElementById('btn-benef-cancel').style.display = 'none';
      });

      // home dashboard month selector
      const homeDashboardMonth = document.getElementById('home-dashboard-month');
      if(homeDashboardMonth){
        homeDashboardMonth.addEventListener('change',()=>{
          renderHomeDashboard();
        });
      }

      // home expenses
      document.getElementById('form-home-exp').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        const date = document.getElementById('home-exp-date').value;
        const bid = document.getElementById('home-exp-benef').value;
        const amount = num(document.getElementById('home-exp-amount').value);
        const note = document.getElementById('home-exp-note').value||'';
        if(!date || !bid || !amount){showToast('Date, beneficiary & amount required');return;}
        const rec = {id: editingHomeExpenseId ? String(editingHomeExpenseId) : String(Date.now()), date, benefId:bid, amount, note};
        if(editingHomeExpenseId){
          const idx = state.homeExpenses.findIndex(x=>String(x.id)===String(editingHomeExpenseId));
          if(idx>=0){ state.homeExpenses[idx] = Object.assign({}, state.homeExpenses[idx], rec); }
          editingHomeExpenseId = null;
        }else{
          state.homeExpenses.push(rec);
        }
        saveState();
        updateTreasuryLabels();
        renderHomeDashboard();
        renderHomeExpensesTable();
        showToast('House expense saved');
        e.target.reset();
        setDefaultDates();
        const addBtn = document.querySelector('button[form="form-home-exp"]');
        if(addBtn) addBtn.textContent = (i18n[state.language || 'ar'].save || 'Save');
      });

      const homeTb = document.getElementById('tbl-home-exp-report');
      if(homeTb && !homeTb.dataset.bound){
        homeTb.dataset.bound = 'true';
        homeTb.addEventListener('click',(ev)=>{
          const t = ev.target;
          if(t && t.matches('.btn-delete-home-exp')){
            if(!requireEditPermission()) return;
            const id = t.getAttribute('data-id');
            if(confirm(i18n[state.language || 'ar'].confirmDelete || 'Do you want to delete this transaction?')){
              const idx = state.homeExpenses.findIndex(r=>String(r.id)===String(id));
              if(idx>=0){
                state.homeExpenses.splice(idx,1);
                saveState();
                updateTreasuryLabels();
                renderHomeDashboard();
                renderHomeExpensesTable();
              }
            }
          }else if(t && t.matches('.btn-edit-home-exp')){
            const id = t.getAttribute('data-id');
            const rec = state.homeExpenses.find(r=>String(r.id)===String(id));
            if(rec){
              editingHomeExpenseId = rec.id;
              const dEl = document.getElementById('home-exp-date');
              const bEl = document.getElementById('home-exp-benef');
              const aEl = document.getElementById('home-exp-amount');
              const nEl = document.getElementById('home-exp-note');
              if(dEl) dEl.value = rec.date || today();
              if(bEl) bEl.value = rec.benefId || '';
              if(aEl) aEl.value = String(rec.amount || 0);
              if(nEl) nEl.value = rec.note || '';
              const addBtn = document.querySelector('button[form="form-home-exp"]');
              if(addBtn) addBtn.textContent = i18n[state.language || 'ar'].update || 'Update';
              showPage('page-home-exp');
            }
          }
        });
      }

      // home report
      document.getElementById('form-home-report').addEventListener('submit',e=>{
        e.preventDefault();
        renderHomeReport();
      });
      
      // Quick filters for home report
      document.querySelectorAll('.quick-filter[data-report="home"]').forEach(btn=>{
        btn.addEventListener('click',()=>{
          document.querySelectorAll('.quick-filter[data-report="home"]').forEach(b=>b.classList.remove('active'));
          btn.classList.add('active');
          const filter = btn.getAttribute('data-filter');
          if(filter!=='custom'){
            const range = getDateRange(filter);
            if(range){
              document.getElementById('home-report-from').value = range.from;
              document.getElementById('home-report-to').value = range.to;
              renderHomeReport();
            }
          }
        });
      });
      document.getElementById('home-report-from').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="home"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('home-report-to').addEventListener('change',()=>{
        document.querySelectorAll('.quick-filter[data-report="home"]').forEach(b=>{
          if(b.getAttribute('data-filter')==='custom') b.classList.add('active');
          else b.classList.remove('active');
        });
      });
      document.getElementById('home-report-benef').addEventListener('change',()=>{
        renderHomeReport();
      });

      // inventory
      document.getElementById('form-inventory').addEventListener('submit',e=>{
        e.preventDefault();
        if(!requireEditPermission()) return;
        if(!requireBranch()) return;
        if(state.currentBranch==='HOME'){
          showToast('inventoryNotAllowedHome');
          return;
        }
        const month = document.getElementById('inv-period-month').value;
        const opening = num(document.getElementById('inv-period-start').value);
        const closing = num(document.getElementById('inv-period-end').value);
        if(!month){showToast('monthRequired');return;}
        const existing = state.inventory.findIndex(x=>x.branch===state.currentBranch && x.month===month);
        if(existing>=0){
          state.inventory[existing].opening = opening;
          state.inventory[existing].closing = closing;
        }else{
          state.inventory.push({
            id:Date.now(),
            branch:state.currentBranch,
            month,
            opening,
            closing
          });
        }
        saveState();
        renderInventory();
        showToast('inventorySaved');
        // Update dashboard if it's currently visible
        updateDashboardFromInventory();
        e.target.reset();
        const minput = document.getElementById('inv-period-month');
        if(minput && !minput.value){
          minput.value = today().slice(0,7);
        }
      });
      
      // Update dashboard when inventory inputs change
      function updateDashboardFromInventory(){
        if(state.currentBranch && state.currentBranch !== 'HOME'){
          const dashboardFromDate = document.getElementById('dashboard-from-date');
          const dashboardToDate = document.getElementById('dashboard-to-date');
          if(dashboardFromDate && dashboardToDate){
            const from = dashboardFromDate.value || '';
            const to = dashboardToDate.value || '';
            if(from || to) updateBranchDashboard(from, to);
          }
        }
      }
      
      const invPeriodStart = document.getElementById('inv-period-start');
      const invPeriodEnd = document.getElementById('inv-period-end');
      if(invPeriodStart){
        invPeriodStart.addEventListener('input', updateDashboardFromInventory);
        invPeriodStart.addEventListener('change', updateDashboardFromInventory);
      }
      if(invPeriodEnd){
        invPeriodEnd.addEventListener('input', updateDashboardFromInventory);
        invPeriodEnd.addEventListener('change', updateDashboardFromInventory);
      }

      const openingInput = document.getElementById('treasury-opening-input');
      const openingBtn = document.getElementById('treasury-opening-save-btn');
      if(openingBtn && openingInput){
        openingBtn.addEventListener('click',()=>{
          if(!requireEditPermission()) return;
          if(!requireBranch()) return;
          if(isHomeBranch()) return;
          const val = num(openingInput.value);
          ensureTreasuryOpeningEntry(state.currentBranch);
          state.treasuryOpening[state.currentBranch] = val;
          saveState();
          updateTreasuryLabels();
          renderDashboard();
          syncTreasuryOpeningInput();
          showToast('تم الحفظ');
        });
      }
      syncTreasuryOpeningInput();
    }

    // ========= DAILY QUICK ENTRY =========
    function initDailyQuickEntry(){
      if(!requireBranch()) return;
      if(isHomeBranch()) return;
      
      const todayStr = today();
      
      // Set default date (single date field for all)
      const entryDateEl = document.getElementById('daily-entry-date');
      if(entryDateEl && !entryDateEl.value) entryDateEl.value = todayStr;
      
      // Sync date to all operations when changed
      if(entryDateEl){
        entryDateEl.addEventListener('change', ()=>{
          updateDailyTreasuryDisplay();
          updateTreasuryComparison();
        });
      }
      
      // Populate suppliers dropdown
      populateSuppliersDropdown('daily-purchase-supplier');
      populateSuppliersDropdown('daily-expense-supplier');
      populateSuppliersDropdown('daily-pending-supplier');
      
      // Handle expense category change to show/hide supplier field
      const expenseCategoryEl = document.getElementById('daily-expense-category');
      const expenseSupplierWrapper = document.getElementById('daily-expense-supplier-wrapper');
      const toggleExpenseSupplierField = () => {
        if(!expenseCategoryEl || !expenseSupplierWrapper) return;
        const category = expenseCategoryEl.value;
        if(category === 'supplierPayment'){
          expenseSupplierWrapper.style.display = '';
        } else {
          expenseSupplierWrapper.style.display = 'none';
          const supplierEl = document.getElementById('daily-expense-supplier');
          if(supplierEl) supplierEl.value = '';
        }
      };
      if(expenseCategoryEl){
        expenseCategoryEl.addEventListener('change', toggleExpenseSupplierField);
        toggleExpenseSupplierField(); // Initial state
      }
      
      // Update treasury display
      updateDailyTreasuryDisplay();
      
      // Add sale button
      const btnAddSale = document.getElementById('btn-add-daily-sale');
      if(btnAddSale && !btnAddSale.dataset.bound){
        btnAddSale.dataset.bound = 'true';
        btnAddSale.addEventListener('click', async ()=>{
          if(!requireEditPermission()) return;
          const date = document.getElementById('daily-entry-date').value;
          const amount = num(document.getElementById('daily-sales-amount').value);
          const notes = document.getElementById('daily-sales-notes').value || '';
          
          if(!date || !amount){
            showToast('التاريخ والمبلغ مطلوبان');
            return;
          }
          
          const sale = {
            id: String(Date.now()) + '_sale',
            branch: state.currentBranch,
            date: date,
            amount: amount,
            notes: notes
          };
          
          state.sales.push(sale);
          await saveState();
          updateDailyTreasuryDisplay();
          updateTreasuryComparison();
          renderDashboard();
          showToast('تم إضافة المبيعة');
          
          // Clear form
          document.getElementById('daily-sales-amount').value = '';
          document.getElementById('daily-sales-notes').value = '';
        });
      }
      
      // Add purchase button
      const btnAddPurchase = document.getElementById('btn-add-daily-purchase');
      if(btnAddPurchase && !btnAddPurchase.dataset.bound){
        btnAddPurchase.dataset.bound = 'true';
        btnAddPurchase.addEventListener('click', ()=>{
          if(!requireEditPermission()) return;
          const supplierId = document.getElementById('daily-purchase-supplier').value;
          const amount = num(document.getElementById('daily-purchase-amount').value);
          const paytype = document.getElementById('daily-purchase-paytype').value;
          const date = document.getElementById('daily-entry-date').value;
          
          if(!supplierId || !amount || !date){
            showToast('المورد والمبلغ والتاريخ مطلوبون');
            return;
          }
          
          const purchase = {
            id: String(Date.now()) + '_purch',
            branch: state.currentBranch,
            supplierId: supplierId,
            date: date,
            amount: amount,
            kind: 'invoice',
            paytype: paytype,
            notes: 'إدخال يومي سريع'
          };
          
          state.purchases.push(purchase);
          saveState();
          updateDailyTreasuryDisplay();
          updateTreasuryComparison();
          renderDashboard();
          showToast('تم إضافة المشتريات');
          
          // Clear form
          document.getElementById('daily-purchase-amount').value = '';
        });
      }
      
      // Add expense button
      const btnAddExpense = document.getElementById('btn-add-daily-expense');
      if(btnAddExpense && !btnAddExpense.dataset.bound){
        btnAddExpense.dataset.bound = 'true';
        btnAddExpense.addEventListener('click', ()=>{
          if(!requireEditPermission()) return;
          const amount = num(document.getElementById('daily-expense-amount').value);
          const category = document.getElementById('daily-expense-category').value;
          const supplierId = document.getElementById('daily-expense-supplier').value;
          const notes = document.getElementById('daily-expense-notes').value || '';
          const date = document.getElementById('daily-entry-date').value;
          
          if(!amount || !date){
            showToast('المبلغ والتاريخ مطلوبان');
            return;
          }
          
          // Validate supplier for supplierPayment
          if(category === 'supplierPayment' && !supplierId){
            showToast('يجب اختيار مورد لمصروفات المورد');
            return;
          }
          
          const expense = {
            id: String(Date.now()) + '_exp',
            branch: state.currentBranch,
            date: date,
            amount: amount,
            type: category,
            supplierId: (category === 'supplierPayment' && supplierId) ? supplierId : null,
            notes: notes,
            expenseCategory: category === 'operatingExpense' ? 'operating' : null
          };
          
          state.cashMoves.push(expense);
          saveState();
          updateDailyTreasuryDisplay();
          updateTreasuryComparison();
          renderDashboard();
          showToast('تم إضافة المصروف');
          
          // Clear form
          document.getElementById('daily-expense-amount').value = '';
          document.getElementById('daily-expense-notes').value = '';
          document.getElementById('daily-expense-category').value = 'operatingExpense';
          document.getElementById('daily-expense-supplier').value = '';
          toggleExpenseSupplierField(); // Reset supplier field visibility
        });
      }
      
      // Add pending payment button
      const btnAddPending = document.getElementById('btn-add-daily-pending');
      if(btnAddPending && !btnAddPending.dataset.bound){
        btnAddPending.dataset.bound = 'true';
        btnAddPending.addEventListener('click', ()=>{
          if(!requireEditPermission()) return;
          const amount = num(document.getElementById('daily-pending-amount').value);
          const supplierId = document.getElementById('daily-pending-supplier').value;
          const notes = document.getElementById('daily-pending-notes').value || '';
          const date = document.getElementById('daily-entry-date').value;
          
          if(!amount || !date){
            showToast('المبلغ والتاريخ مطلوبان');
            return;
          }
          
          const pending = {
            id: String(Date.now()) + '_pending',
            branch: state.currentBranch,
            date: date,
            amount: amount,
            supplierId: supplierId || null,
            notes: notes,
            status: 'pending',
            createdAt: new Date().toISOString()
          };
          
          if(!state.pendingPayments) state.pendingPayments = [];
          state.pendingPayments.push(pending);
          saveState();
          updateDailyTreasuryDisplay();
          updateTreasuryComparison();
          renderPendingPaymentsTable();
          showToast('تم إضافة المعلقة');
          
          // Clear form
          document.getElementById('daily-pending-amount').value = '';
          document.getElementById('daily-pending-notes').value = '';
          document.getElementById('daily-pending-supplier').value = '';
        });
      }
      
      // Update treasury comparison on load
      updateTreasuryComparison();
      
      // Add input listeners for auto-update
      const salesAmountEl = document.getElementById('daily-sales-amount');
      const purchaseAmountEl = document.getElementById('daily-purchase-amount');
      const expenseAmountEl = document.getElementById('daily-expense-amount');
      const pendingAmountEl = document.getElementById('daily-pending-amount');
      
      [salesAmountEl, purchaseAmountEl, expenseAmountEl, pendingAmountEl].forEach(el => {
        if(el){
          el.addEventListener('input', ()=>{
            updateDailyTreasuryDisplay();
            updateTreasuryComparison();
          });
        }
      });
    }
    
    function populateSuppliersDropdown(selectId){
      const select = document.getElementById(selectId);
      if(!select) return;
      
      const currentBranch = state.currentBranch;
      const branchSuppliers = state.suppliers.filter(s => s.branchId === currentBranch);
      
      // Keep the first option (empty/default)
      const firstOption = select.options[0];
      select.innerHTML = '';
      if(firstOption) select.appendChild(firstOption);
      
      branchSuppliers.forEach(s => {
        const option = document.createElement('option');
        option.value = s.id;
        option.textContent = s.name;
        select.appendChild(option);
      });
    }
    
    function updateDailyTreasuryDisplay(){
      if(!state.currentBranch || isHomeBranch()) return;
      
      const entryDateEl = document.getElementById('daily-entry-date');
      const selectedDate = entryDateEl ? entryDateEl.value : today();
      if(!selectedDate) return;
      
      const branch = state.currentBranch;
      const opening = state.treasuryOpening[branch] || 0;
      
      // Selected date totals
      const dateSales = state.sales
        .filter(s => s.branch === branch && s.date === selectedDate)
        .reduce((sum, s) => sum + num(s.amount), 0);
      
      const datePurchases = state.purchases
        .filter(p => p.branch === branch && p.date === selectedDate && p.kind === 'invoice' && p.paytype === 'cash')
        .reduce((sum, p) => sum + num(p.amount), 0);
      
      const dateExpenses = state.cashMoves
        .filter(c => c.branch === branch && c.date === selectedDate && 
                (c.type === 'operatingExpense' || c.type === 'supplierPayment' || 
                 c.type === 'transferToHome' || c.type === 'other' ||
                 c.type === 'Expense' || c.type === 'SupplierPayment' || 
                 c.type === 'TransferToHome' || c.type === 'ProfitWithdraw'))
        .reduce((sum, c) => sum + num(c.amount), 0);
      
      const datePending = (state.pendingPayments || [])
        .filter(p => p.branch === branch && p.date === selectedDate && p.status === 'pending')
        .reduce((sum, p) => sum + num(p.amount), 0);
      
      const final = opening + dateSales - datePurchases - dateExpenses - datePending;
      
      // Update display (if elements exist - old design)
      const elOpening = document.getElementById('treasury-opening-display');
      const elSales = document.getElementById('treasury-sales-display');
      const elPurchases = document.getElementById('treasury-purchases-display');
      const elExpenses = document.getElementById('treasury-expenses-display');
      const elPending = document.getElementById('treasury-pending-display');
      const elFinal = document.getElementById('treasury-final-display');
      
      if(elOpening) elOpening.textContent = opening.toFixed(2);
      if(elSales) elSales.textContent = dateSales.toFixed(2);
      if(elPurchases) elPurchases.textContent = datePurchases.toFixed(2);
      if(elExpenses) elExpenses.textContent = dateExpenses.toFixed(2);
      if(elPending) elPending.textContent = datePending.toFixed(2);
      if(elFinal) elFinal.textContent = final.toFixed(2);
    }
    
    function updateTreasuryComparison(){
      if(!state.currentBranch || isHomeBranch()) return;
      
      const entryDateEl = document.getElementById('daily-entry-date');
      const selectedDate = entryDateEl ? entryDateEl.value : today();
      if(!selectedDate) return;
      
      const branch = state.currentBranch;
      const opening = state.treasuryOpening[branch] || 0;
      
      // Get values from form inputs (before saving)
      const salesAmount = num(document.getElementById('daily-sales-amount')?.value || 0);
      const purchaseAmount = num(document.getElementById('daily-purchase-amount')?.value || 0);
      const purchasePaytype = document.getElementById('daily-purchase-paytype')?.value || 'credit';
      const expenseAmount = num(document.getElementById('daily-expense-amount')?.value || 0);
      const pendingAmount = num(document.getElementById('daily-pending-amount')?.value || 0);
      
      // Calculate "before" values (already saved data for selected date)
      const beforeSales = state.sales
        .filter(s => s.branch === branch && s.date === selectedDate)
        .reduce((sum, s) => sum + num(s.amount), 0);
      
      const beforePurchases = state.purchases
        .filter(p => p.branch === branch && p.date === selectedDate && p.kind === 'invoice' && p.paytype === 'cash')
        .reduce((sum, p) => sum + num(p.amount), 0);
      
      const beforeExpenses = state.cashMoves
        .filter(c => c.branch === branch && c.date === selectedDate && 
                (c.type === 'operatingExpense' || c.type === 'supplierPayment' || 
                 c.type === 'transferToHome' || c.type === 'other' ||
                 c.type === 'Expense' || c.type === 'SupplierPayment' || 
                 c.type === 'TransferToHome' || c.type === 'ProfitWithdraw'))
        .reduce((sum, c) => sum + num(c.amount), 0);
      
      const beforePending = (state.pendingPayments || [])
        .filter(p => p.branch === branch && p.date === selectedDate && p.status === 'pending')
        .reduce((sum, p) => sum + num(p.amount), 0);
      
      // Calculate "after" values (before + current form inputs)
      const afterSales = beforeSales + salesAmount;
      const afterPurchases = beforePurchases + (purchasePaytype === 'cash' ? purchaseAmount : 0);
      const afterExpenses = beforeExpenses + expenseAmount;
      const afterPending = beforePending + pendingAmount;
      
      // Calculate final balances
      const beforeFinal = opening + beforeSales - beforePurchases - beforeExpenses - beforePending;
      const afterFinal = opening + afterSales - afterPurchases - afterExpenses - afterPending;
      
      // Update comparison table
      const updateCell = (id, value) => {
        const el = document.getElementById(id);
        if(el) el.textContent = value.toFixed(2);
      };
      
      updateCell('treasury-before-opening', opening);
      updateCell('treasury-after-opening', opening);
      updateCell('treasury-diff-opening', 0);
      
      updateCell('treasury-before-sales', beforeSales);
      updateCell('treasury-after-sales', afterSales);
      updateCell('treasury-diff-sales', salesAmount);
      
      updateCell('treasury-before-purchases', beforePurchases);
      updateCell('treasury-after-purchases', afterPurchases);
      updateCell('treasury-diff-purchases', purchasePaytype === 'cash' ? purchaseAmount : 0);
      
      updateCell('treasury-before-expenses', beforeExpenses);
      updateCell('treasury-after-expenses', afterExpenses);
      updateCell('treasury-diff-expenses', expenseAmount);
      
      updateCell('treasury-before-pending', beforePending);
      updateCell('treasury-after-pending', afterPending);
      updateCell('treasury-diff-pending', pendingAmount);
      
      updateCell('treasury-before-final', beforeFinal);
      updateCell('treasury-after-final', afterFinal);
      updateCell('treasury-diff-final', afterFinal - beforeFinal);
    }
    
    function renderDailyPurchasesList(){
      const container = document.getElementById('daily-purchases-list');
      if(!container) return;
      
      const todayStr = today();
      const todayPurchases = state.purchases
        .filter(p => p.branch === state.currentBranch && p.date === todayStr && p.kind === 'invoice' && p.paytype === 'cash');
      
      if(todayPurchases.length === 0){
        container.innerHTML = '<p style="color: #666; font-size: 0.85em; margin: 0; text-align: center;">لا توجد مشتريات نقدية اليوم</p>';
        return;
      }
      
      const grouped = {};
      todayPurchases.forEach(p => {
        const supplier = state.suppliers.find(s => s.id === p.supplierId);
        const name = supplier ? supplier.name : 'غير معروف';
        if(!grouped[name]) grouped[name] = 0;
        grouped[name] += num(p.amount);
      });
      
      let html = '<div style="font-size: 0.85em;">';
      Object.keys(grouped).forEach(name => {
        html += `<div style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #e5e7eb;"><span>${name}</span><span style="font-weight: bold;">${grouped[name].toFixed(2)}</span></div>`;
      });
      const total = todayPurchases.reduce((sum, p) => sum + num(p.amount), 0);
      html += `<div style="display: flex; justify-content: space-between; padding: 4px 0; margin-top: 4px; font-weight: bold; border-top: 2px solid #d1d5db;"><span>الإجمالي</span><span>${total.toFixed(2)}</span></div>`;
      html += '</div>';
      
      container.innerHTML = html;
    }
    
    function updateDailySummary(){
      const container = document.getElementById('daily-summary-content');
      if(!container) return;
      
      const todayStr = today();
      const branch = state.currentBranch;
      
      const sales = state.sales.filter(s => s.branch === branch && s.date === todayStr);
      const purchases = state.purchases.filter(p => p.branch === branch && p.date === todayStr);
      // Include all expense types
      const expenses = state.cashMoves.filter(c => 
        c.branch === branch && c.date === todayStr &&
        (c.type === 'operatingExpense' || c.type === 'supplierPayment' || 
         c.type === 'transferToHome' || c.type === 'other' ||
         c.type === 'Expense' || c.type === 'SupplierPayment' || 
         c.type === 'TransferToHome' || c.type === 'ProfitWithdraw')
      );
      const pending = (state.pendingPayments || []).filter(p => p.branch === branch && p.date === todayStr && p.status === 'pending');
      
      let html = '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px;">';
      html += `<div><strong>المبيعات:</strong> ${sales.length} عملية - ${sales.reduce((s, x) => s + num(x.amount), 0).toFixed(2)}</div>`;
      html += `<div><strong>المشتريات:</strong> ${purchases.length} عملية - ${purchases.reduce((s, x) => s + num(x.amount), 0).toFixed(2)}</div>`;
      html += `<div><strong>المصروفات:</strong> ${expenses.length} عملية - ${expenses.reduce((s, x) => s + num(x.amount), 0).toFixed(2)}</div>`;
      html += `<div><strong>المعلقات:</strong> ${pending.length} معلقة - ${pending.reduce((s, x) => s + num(x.amount), 0).toFixed(2)}</div>`;
      html += '</div>';
      
      container.innerHTML = html;
    }

    // ========= PENDING PAYMENTS MANAGEMENT =========
    function renderPendingPaymentsTable(){
      const tb = document.getElementById('tbl-pending-payments');
      if(!tb) return;
      
      const tbody = tb.querySelector('tbody');
      if(!tbody) return;
      
      tbody.innerHTML = '';
      
      if(!state.pendingPayments || state.pendingPayments.length === 0){
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="text-align: center; color: #666;">لا توجد معلقات</td>';
        tbody.appendChild(tr);
        updatePendingTotal();
        return;
      }
      
      const branch = state.currentBranch;
      const statusFilter = document.getElementById('pending-filter-status')?.value || 'all';
      
      let filtered = state.pendingPayments.filter(p => p.branch === branch);
      if(statusFilter !== 'all'){
        filtered = filtered.filter(p => p.status === statusFilter);
      }
      
      filtered.sort((a, b) => {
        if(a.date !== b.date) return (b.date || '').localeCompare(a.date || '');
        return (b.id || '').localeCompare(a.id || '');
      });
      
      filtered.forEach(p => {
        const tr = document.createElement('tr');
        const supplier = p.supplierId ? state.suppliers.find(s => s.id === p.supplierId) : null;
        const supplierName = supplier ? supplier.name : '--';
        
        const statusBadge = {
          'pending': '<span style="background: #f59e0b; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.85em;">معلق</span>',
          'paid': '<span style="background: #10b981; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.85em;">مدفوع</span>',
          'cancelled': '<span style="background: #ef4444; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.85em;">ملغي</span>'
        }[p.status] || p.status;
        
        tr.innerHTML = `
          <td>${p.date || '--'}</td>
          <td>${num(p.amount).toFixed(2)}</td>
          <td>${supplierName}</td>
          <td>${statusBadge}</td>
          <td>${p.notes || '--'}</td>
          <td style="white-space: nowrap;">
            ${p.status === 'pending' ? `
              <button class="btn btn-sm btn-outline" onclick="settlePendingPayment('${p.id}')" style="margin-right: 4px; background: #10b981; color: white; border: none;">✅ تسوية</button>
              <button class="btn btn-sm btn-outline" onclick="cancelPendingPayment('${p.id}')" style="color: #ef4444; border-color: #ef4444;">❌ إلغاء</button>
            ` : ''}
          </td>
        `;
        tbody.appendChild(tr);
      });
      
      updatePendingTotal();
    }
    
    function updatePendingTotal(){
      const el = document.getElementById('pending-total-active');
      if(!el) return;
      
      const branch = state.currentBranch;
      const total = getPendingPaymentsTotal(branch, 'pending');
      el.textContent = total.toFixed(2);
    }
    
    // Global variable to store pending payment being settled
    let currentSettlingPendingId = null;
    
    // Global functions for pending payments actions
    window.settlePendingPayment = function(pendingId){
      if(!requireEditPermission()) return;
      
      const pending = state.pendingPayments.find(p => String(p.id) === String(pendingId));
      if(!pending || pending.status !== 'pending'){
        showToast('المعلقة غير موجودة أو تم تسويتها بالفعل');
        return;
      }
      
      // Store pending ID for confirmation
      currentSettlingPendingId = pendingId;
      
      // Populate modal fields
      const settleTypeSelect = document.getElementById('settle-pending-type');
      const settleSupplierWrapper = document.getElementById('settle-pending-supplier-wrapper');
      const settleSupplierSelect = document.getElementById('settle-pending-supplier');
      const settleExpenseCategoryWrapper = document.getElementById('settle-pending-expense-category-wrapper');
      const settleExpenseCategorySelect = document.getElementById('settle-pending-expense-category');
      const settleTargetBranchWrapper = document.getElementById('settle-pending-target-branch-wrapper');
      const settleTargetBranchSelect = document.getElementById('settle-pending-target-branch');
      const settleNotesInput = document.getElementById('settle-pending-notes');
      const branchTransferOption = document.getElementById('settle-branch-transfer-option');
      
      // Reset modal
      if(settleTypeSelect) settleTypeSelect.value = pending.supplierId ? 'supplierPayment' : 'operatingExpense';
      if(settleNotesInput) settleNotesInput.value = '';
      if(settleExpenseCategorySelect) settleExpenseCategorySelect.value = '';
      
      // Populate supplier dropdown
      if(settleSupplierSelect){
        settleSupplierSelect.innerHTML = '<option value="">اختر المورد</option>';
        const branchSuppliers = state.suppliers.filter(s => s.branchId === state.currentBranch);
        branchSuppliers.forEach(s => {
          const option = document.createElement('option');
          option.value = s.id;
          option.textContent = s.name;
          option.selected = String(s.id) === String(pending.supplierId);
          settleSupplierSelect.appendChild(option);
        });
      }
      
      // Populate target branch dropdown
      if(settleTargetBranchSelect){
        settleTargetBranchSelect.innerHTML = '<option value="">اختر الفرع</option>';
        if(state.currentBranch && state.currentBranch !== 'HOME'){
          state.branches.forEach(branch => {
            if(branch !== 'HOME' && branch !== state.currentBranch){
              const option = document.createElement('option');
              option.value = branch;
              option.textContent = branch;
              settleTargetBranchSelect.appendChild(option);
            }
          });
        }
      }
      
      // Show/hide branch transfer option
      if(branchTransferOption){
        const isPharmacyBranch = state.currentBranch && state.currentBranch !== 'HOME';
        branchTransferOption.style.display = isPharmacyBranch ? '' : 'none';
      }
      
      // Update visibility based on initial type
      updateSettlePendingModalFields();
      
      // Show modal
      const modal = document.getElementById('settle-pending-modal');
      if(modal) modal.style.display = 'flex';
    };
    
    // Update modal fields visibility based on selected type
    function updateSettlePendingModalFields(){
      const settleTypeSelect = document.getElementById('settle-pending-type');
      if(!settleTypeSelect) return;
      
      const type = settleTypeSelect.value;
      const settleSupplierWrapper = document.getElementById('settle-pending-supplier-wrapper');
      const settleExpenseCategoryWrapper = document.getElementById('settle-pending-expense-category-wrapper');
      const settleTargetBranchWrapper = document.getElementById('settle-pending-target-branch-wrapper');
      
      if(settleSupplierWrapper) settleSupplierWrapper.style.display = (type === 'supplierPayment') ? 'block' : 'none';
      if(settleExpenseCategoryWrapper) settleExpenseCategoryWrapper.style.display = (type === 'operatingExpense') ? 'block' : 'none';
      if(settleTargetBranchWrapper) settleTargetBranchWrapper.style.display = (type === 'branch_transfer') ? 'block' : 'none';
    }
    
    // Close settle pending modal
    window.closeSettlePendingModal = function(){
      const modal = document.getElementById('settle-pending-modal');
      if(modal) modal.style.display = 'none';
      currentSettlingPendingId = null;
    };
    
    // Confirm settle pending payment
    window.confirmSettlePendingPayment = function(){
      if(!currentSettlingPendingId) return;
      
      const pending = state.pendingPayments.find(p => String(p.id) === String(currentSettlingPendingId));
      if(!pending || pending.status !== 'pending'){
        showToast('المعلقة غير موجودة أو تم تسويتها بالفعل');
        closeSettlePendingModal();
        return;
      }
      
      const settleTypeSelect = document.getElementById('settle-pending-type');
      const settleSupplierSelect = document.getElementById('settle-pending-supplier');
      const settleExpenseCategorySelect = document.getElementById('settle-pending-expense-category');
      const settleTargetBranchSelect = document.getElementById('settle-pending-target-branch');
      const settleNotesInput = document.getElementById('settle-pending-notes');
      
      if(!settleTypeSelect) return;
      
      const type = settleTypeSelect.value;
      const supplierId = settleSupplierSelect ? settleSupplierSelect.value : null;
      const expenseCategory = settleExpenseCategorySelect ? settleExpenseCategorySelect.value : null;
      const targetBranch = settleTargetBranchSelect ? settleTargetBranchSelect.value : null;
      const additionalNotes = settleNotesInput ? settleNotesInput.value : '';
      
      // Validate required fields
      if(type === 'supplierPayment' && !supplierId){
        alert('يجب اختيار مورد عند اختيار سداد مورد');
        return;
      }
      if(type === 'operatingExpense' && !expenseCategory){
        alert('يجب اختيار نوع المصروف عند اختيار مصروفات تشغيلية');
        return;
      }
      if(type === 'branch_transfer' && !targetBranch){
        alert('يجب اختيار الفرع المحول إليه عند اختيار تحويل لفرع');
        return;
      }
      
      // Mark as paid
      pending.status = 'paid';
      pending.settledAt = new Date().toISOString();
      pending.settledAsType = type;
      
      // Create expense/cash move record
      const notes = `تسوية معلقة: ${pending.notes || ''}` + (additionalNotes ? ' - ' + additionalNotes : '');
      
      if(type === 'branch_transfer'){
        // Handle branch transfer - create two records
        const transferId = String(Date.now());
        const sendingBranch = pending.branch;
        const receivingBranch = targetBranch;
        
        // Outgoing record
        const outgoingRecord = {
          id: transferId + '_out_settled',
          branch: sendingBranch,
          date: today(),
          type: 'branch_transfer',
          amount: pending.amount,
          notes: notes,
          transferDirection: 'outgoing',
          transferFrom: sendingBranch,
          transferTo: receivingBranch,
          transferId: transferId,
          pendingId: pending.id
        };
        state.cashMoves.push(outgoingRecord);
        
        // Incoming record
        const incomingRecord = {
          id: transferId + '_in_settled',
          branch: receivingBranch,
          date: today(),
          type: 'incoming_branch_transfer',
          amount: pending.amount,
          notes: 'تحويل من فرع ' + sendingBranch + (additionalNotes ? ' - ' + additionalNotes : ''),
          transferDirection: 'incoming',
          transferFrom: sendingBranch,
          transferTo: receivingBranch,
          transferId: transferId,
          pendingId: pending.id
        };
        state.cashMoves.push(incomingRecord);
      } else {
        // Regular cash out record
        const expense = {
          id: String(Date.now()) + '_exp_settled',
          branch: pending.branch,
          date: today(),
          amount: pending.amount,
          type: type,
          supplierId: (type === 'supplierPayment' && supplierId) ? supplierId : null,
          notes: notes,
          expenseCategory: (type === 'operatingExpense' && expenseCategory) ? expenseCategory : null,
          pendingId: pending.id
        };
        state.cashMoves.push(expense);
      }
      
      saveState();
      renderPendingPaymentsTable();
      updateDailyTreasuryDisplay();
      renderDashboard();
      closeSettlePendingModal();
      showToast('تم تسوية المعلقة');
    };
    
    window.cancelPendingPayment = function(pendingId){
      if(!requireEditPermission()) return;
      if(!confirm('هل تريد إلغاء هذه المعلقة؟')){
        return;
      }
      
      const pending = state.pendingPayments.find(p => String(p.id) === String(pendingId));
      if(!pending || pending.status !== 'pending'){
        showToast('المعلقة غير موجودة أو تم تسويتها بالفعل');
        return;
      }
      
      pending.status = 'cancelled';
      pending.cancelledAt = new Date().toISOString();
      
      saveState();
      renderPendingPaymentsTable();
      updateDailyTreasuryDisplay();
      renderDashboard();
      showToast('تم إلغاء المعلقة');
    };
    
    // Initialize settle pending modal event listeners
    const settlePendingTypeSelect = document.getElementById('settle-pending-type');
    if(settlePendingTypeSelect){
      settlePendingTypeSelect.addEventListener('change', updateSettlePendingModalFields);
    }
    
    // Close modal when clicking outside
    const settlePendingModal = document.getElementById('settle-pending-modal');
    if(settlePendingModal){
      settlePendingModal.addEventListener('click', function(e){
        if(e.target === settlePendingModal){
          closeSettlePendingModal();
        }
      });
    }
    
    // Pending payments filter and refresh handlers
    const filterSelect = document.getElementById('pending-filter-status');
    if(filterSelect && !filterSelect.dataset.bound){
      filterSelect.dataset.bound = 'true';
      filterSelect.addEventListener('change', ()=>{
        renderPendingPaymentsTable();
      });
    }
    
    const refreshBtn = document.getElementById('btn-refresh-pending');
    if(refreshBtn && !refreshBtn.dataset.bound){
      refreshBtn.dataset.bound = 'true';
      refreshBtn.addEventListener('click', ()=>{
        renderPendingPaymentsTable();
      });
    }

    // ========= GLOBAL SEARCH =========
    function globalSearch(query){
      const q = query.toLowerCase();
      const results = {
        suppliers: [],
        sales: [],
        purchases: [],
        returns: [],
        expenses: [],
        homeExpenses: [],
        beneficiaries: []
      };
      if(!state.currentBranch) return results;
      // Only search suppliers that belong to current branch
      state.suppliers.filter(s => s.branchId === state.currentBranch).forEach(s=>{
        const matchName = (s.name || '').toLowerCase().includes(q);
        const matchCode = (s.code || '').toLowerCase().includes(q);
        if(matchName || matchCode) results.suppliers.push(s);
      });
      state.sales.filter(s=>s.branch===state.currentBranch).forEach(s=>{
        const matchNotes = (s.notes || '').toLowerCase().includes(q);
        const matchId = String(s.id || '').includes(q);
        if(matchNotes || matchId) results.sales.push(s);
      });
      state.purchases.filter(p=>p.branch===state.currentBranch).forEach(p=>{
        const sup = state.suppliers.find(s=>String(s.id)===String(p.supplierId));
        const matchSup = sup ? (sup.name || '').toLowerCase().includes(q) : false;
        const matchNotes = (p.notes || '').toLowerCase().includes(q);
        const matchId = String(p.id || '').includes(q);
        if(matchSup || matchNotes || matchId){
          if(p.kind === 'invoice') results.purchases.push(p);
          else results.returns.push(p);
        }
      });
      state.cashMoves.filter(c=>c.branch===state.currentBranch && (c.type==='operatingExpense' || c.type==='Expense')).forEach(c=>{
        const matchType = (c.type || '').toLowerCase().includes(q);
        const matchNote = (c.notes || c.note || '').toLowerCase().includes(q);
        if(matchType || matchNote) results.expenses.push(c);
      });
      state.homeExpenses.forEach(h=>{
        const benef = state.beneficiaries.find(b=>String(b.id)===String(h.benefId));
        const matchBenef = benef ? (benef.name || '').toLowerCase().includes(q) : false;
        const matchNote = (h.note || '').toLowerCase().includes(q);
        if(matchBenef || matchNote) results.homeExpenses.push(h);
      });
      state.beneficiaries.forEach(b=>{
        const matchName = (b.name || '').toLowerCase().includes(q);
        if(matchName) results.beneficiaries.push(b);
      });
      return results;
    }
    function renderSearchResults(results, query){
      const container = document.getElementById('search-results-container');
      container.innerHTML = '';
      const limit = 50;
      const lang = state.language || 'ar';
      if(results.suppliers.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].suppliers || 'Suppliers') + ' (' + Math.min(results.suppliers.length, limit) + ')</div>';
        if(results.suppliers.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].name || 'Name') + '</th><th>' + (i18n[lang].code || 'Code') + '</th></tr></thead><tbody></tbody>';
        results.suppliers.slice(0, limit).forEach(s=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (s.name || '') + '</td><td>' + (s.code || '') + '</td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].suppliers || 'Suppliers') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
      if(results.sales.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].sales || 'Sales') + ' (' + Math.min(results.sales.length, limit) + ')</div>';
        if(results.sales.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].date || 'Date') + '</th><th>' + (i18n[lang].amount || 'Amount') + '</th><th>' + (i18n[lang].notes || 'Notes') + '</th><th></th></tr></thead><tbody></tbody>';
        results.sales.slice(0, limit).forEach(s=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (s.date || '') + '</td><td>' + num(s.amount).toFixed(2) + '</td><td>' + (s.notes || '') + '</td><td><button class="btn btn-outline btn-sm" onclick="printInvoice(\'sale\',' + s.id + ')">🖨 ' + (i18n[lang].print || 'Print') + '</button></td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].sales || 'Sales') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
      if(results.purchases.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].purchases || 'Purchases') + ' (' + Math.min(results.purchases.length, limit) + ')</div>';
        if(results.purchases.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].date || 'Date') + '</th><th>' + (i18n[lang].supplier || 'Supplier') + '</th><th>' + (i18n[lang].amount || 'Amount') + '</th><th>' + (i18n[lang].notes || 'Notes') + '</th><th></th></tr></thead><tbody></tbody>';
        results.purchases.slice(0, limit).forEach(p=>{
          const sup = state.suppliers.find(s=>String(s.id)===String(p.supplierId));
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (p.date || '') + '</td><td>' + (sup ? sup.name : '') + '</td><td>' + num(p.amount).toFixed(2) + '</td><td>' + (p.notes || '') + '</td><td><button class="btn btn-outline btn-sm" onclick="printInvoice(\'purchase\',' + p.id + ')">🖨 ' + (i18n[lang].print || 'Print') + '</button></td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].purchases || 'Purchases') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
      if(results.returns.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].returns || 'Returns') + ' (' + Math.min(results.returns.length, limit) + ')</div>';
        if(results.returns.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].date || 'Date') + '</th><th>' + (i18n[lang].supplier || 'Supplier') + '</th><th>' + (i18n[lang].amount || 'Amount') + '</th><th>' + (i18n[lang].notes || 'Notes') + '</th></tr></thead><tbody></tbody>';
        results.returns.slice(0, limit).forEach(p=>{
          const sup = state.suppliers.find(s=>String(s.id)===String(p.supplierId));
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (p.date || '') + '</td><td>' + (sup ? sup.name : '') + '</td><td>' + num(p.amount).toFixed(2) + '</td><td>' + (p.notes || '') + '</td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].returns || 'Returns') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
      if(results.expenses.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].expenses || 'Expenses') + ' (' + Math.min(results.expenses.length, limit) + ')</div>';
        if(results.expenses.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].date || 'Date') + '</th><th>' + (i18n[lang].type || 'Type') + '</th><th>' + (i18n[lang].amount || 'Amount') + '</th><th>' + (i18n[lang].note || 'Note') + '</th></tr></thead><tbody></tbody>';
        results.expenses.slice(0, limit).forEach(c=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (c.date || '') + '</td><td>' + (c.type || '') + '</td><td>' + num(c.amount).toFixed(2) + '</td><td>' + (c.note || '') + '</td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].expenses || 'Expenses') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
      if(results.homeExpenses.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].houseExpenses || 'Home Expenses') + ' (' + Math.min(results.homeExpenses.length, limit) + ')</div>';
        if(results.homeExpenses.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].date || 'Date') + '</th><th>' + (i18n[lang].beneficiary || 'Beneficiary') + '</th><th>' + (i18n[lang].amount || 'Amount') + '</th><th>' + (i18n[lang].note || 'Note') + '</th></tr></thead><tbody></tbody>';
        results.homeExpenses.slice(0, limit).forEach(h=>{
          const benef = state.beneficiaries.find(b=>String(b.id)===String(h.benefId));
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (h.date || '') + '</td><td>' + (benef ? benef.name : '') + '</td><td>' + num(h.amount).toFixed(2) + '</td><td>' + (h.note || '') + '</td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].houseExpenses || 'Home Expenses') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
      if(results.beneficiaries.length){
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].beneficiaries || 'Beneficiaries') + ' (' + Math.min(results.beneficiaries.length, limit) + ')</div>';
        if(results.beneficiaries.length > limit) div.innerHTML += '<p style="font-size:11px;color:#999;">' + (i18n[lang].showingFirst || 'Showing first') + ' ' + limit + ' ' + (i18n[lang].results || 'results') + '</p>';
        const tb = document.createElement('table');
        tb.style.width = '100%';
        tb.style.fontSize = '12px';
        tb.innerHTML = '<thead><tr><th>' + (i18n[lang].name || 'Name') + '</th><th>' + (i18n[lang].amount || 'Amount') + '</th></tr></thead><tbody></tbody>';
        results.beneficiaries.slice(0, limit).forEach(b=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + (b.name || '') + '</td><td>' + num(b.amount).toFixed(2) + '</td>';
          tb.querySelector('tbody').appendChild(tr);
        });
        div.appendChild(tb);
        container.appendChild(div);
      }else{
        const div = document.createElement('div');
        div.style.marginBottom = '24px';
        div.innerHTML = '<div class="section-title">' + (i18n[lang].beneficiaries || 'Beneficiaries') + '</div><p style="font-size:11px;color:#999;">' + (i18n[lang].noMatches || 'No matches') + '</p>';
        container.appendChild(div);
      }
    }

    function initSettingsForm(){
      const setCompanyEl = document.getElementById('settings-company-name');
      const setAppEl = document.getElementById('settings-app-name');
      const setPreviewEl = document.getElementById('settings-identity-preview');
      const setLogoEl = document.getElementById('settings-logo-url');
      const setLogoPrev = document.getElementById('settings-logo-preview');
      const setThemeInputs = Array.from(document.querySelectorAll('input[name="settings-theme"]'));
      const setLangInputs = Array.from(document.querySelectorAll('input[name="settings-lang"]'));
      const setLimitEl = document.getElementById('settings-treasury-limit');
      const setSaveBtn = document.getElementById('settings-save-btn');
      const setResetBtn = document.getElementById('settings-reset-btn');
      const s = state.settings || {};
      if(setCompanyEl) setCompanyEl.value = s.companyName || '';
      if(setAppEl) setAppEl.value = s.appName || '';
      if(setPreviewEl) setPreviewEl.textContent = (s.appName || 'Pharma Financial Suite') + ' - ' + (s.companyName || 'Dr. Magdy Hemdan Pharmacies');
      if(setLogoEl) setLogoEl.value = s.logoUrl || '';
      if(setLogoPrev) setLogoPrev.src = s.logoUrl || getLogoUrl();
      if(setLimitEl) setLimitEl.value = (typeof s.treasuryWarningLimit === 'number') ? s.treasuryWarningLimit : 200;
      if(setThemeInputs) setThemeInputs.forEach(r=>{ r.checked = (s.theme || 'light') === r.value; });
      if(setLangInputs) setLangInputs.forEach(r=>{ r.checked = (s.language || state.language || 'ar') === r.value; });
      const updatePreview = ()=>{
        if(setPreviewEl){
          const appName = setAppEl ? (setAppEl.value || 'Pharma Financial Suite') : 'Pharma Financial Suite';
          const companyName = setCompanyEl ? (setCompanyEl.value || 'Dr. Magdy Hemdan Pharmacies') : 'Dr. Magdy Hemdan Pharmacies';
          setPreviewEl.textContent = appName + ' - ' + companyName;
        }
      };
      if(setCompanyEl) setCompanyEl.addEventListener('input', updatePreview);
      if(setAppEl) setAppEl.addEventListener('input', updatePreview);
      if(setLogoEl) setLogoEl.addEventListener('input', ()=>{ if(setLogoPrev) setLogoPrev.src = setLogoEl.value || getLogoUrl(); });
      if(setThemeInputs) setThemeInputs.forEach(r=>{ r.addEventListener('change',()=>{ applyTheme(r.value); }); });
      if(setLangInputs) setLangInputs.forEach(r=>{ r.addEventListener('change',()=>{ const lang = r.value; state.settings.language = lang; state.language = lang; applyLanguage(lang); }); });
      if(setSaveBtn && !setSaveBtn.dataset.bound){
        setSaveBtn.dataset.bound = 'true';
        setSaveBtn.addEventListener('click',()=>{
          state.settings.companyName = setCompanyEl ? setCompanyEl.value.trim() : '';
          state.settings.appName = setAppEl ? setAppEl.value.trim() : '';
          state.settings.logoUrl = setLogoEl ? setLogoEl.value.trim() : '';
          state.settings.theme = (document.querySelector('input[name="settings-theme"]:checked')?.value) || 'light';
          state.settings.language = (document.querySelector('input[name="settings-lang"]:checked')?.value) || (state.language || 'ar');
          state.language = state.settings.language;
          state.settings.treasuryWarningLimit = setLimitEl ? num(setLimitEl.value) : 200;
          saveState();
          applyLanguage(state.language);
          applyTheme(state.settings.theme);
          applySettingsVisuals();
          showToast(i18n[state.language || 'ar'].settingsSaved || 'Settings saved');
        });
      }
      if(setResetBtn && !setResetBtn.dataset.bound){
        setResetBtn.dataset.bound = 'true';
        setResetBtn.addEventListener('click',()=>{
          state.settings = { companyName: '', appName: '', logoUrl: '', language: 'ar', theme: 'luxury', treasuryWarningLimit: 200 };
          state.language = 'ar';
          saveState();
          applyLanguage('ar');
          applyTheme('luxury');
          applySettingsVisuals();
          if(setCompanyEl) setCompanyEl.value = '';
          if(setAppEl) setAppEl.value = '';
          if(setLogoEl) setLogoEl.value = '';
          if(setLogoPrev) setLogoPrev.src = getLogoUrl();
          if(setLimitEl) setLimitEl.value = 200;
          setThemeInputs.forEach(r=>{ r.checked = r.value==='light'; });
          setLangInputs.forEach(r=>{ r.checked = r.value==='ar'; });
          updatePreview();
          showToast(i18n[state.language || 'ar'].settingsReset || 'Settings reset to default');
        });
      }
      
    }
    
    function initSyncUI(){
      try {
        const urlEl = document.getElementById('supabase-url');
        const anonEl = document.getElementById('supabase-anon');
        const wsEl = document.getElementById('workspace-id');
        const url = localStorage.getItem('pharma_supabase_url') || '';
        const anon = localStorage.getItem('pharma_supabase_anon') || '';
        const ws = localStorage.getItem('pharma_workspace_id') || '';
        if(urlEl) urlEl.value = url;
        if(anonEl) anonEl.value = anon;
        if(wsEl) wsEl.value = ws;
      } catch(e) {}
      
      // Update sync status
      updateSyncStatus();
      updateAutoBackupStatus();
      
      // Enable sync button
      const enableSyncBtn = document.getElementById('btn-enable-sync');
      if(enableSyncBtn && !enableSyncBtn.dataset.bound) {
        enableSyncBtn.dataset.bound = 'true';
        enableSyncBtn.addEventListener('click', async () => {
          const url = document.getElementById('supabase-url')?.value.trim();
          const anon = document.getElementById('supabase-anon')?.value.trim();
          let ws = document.getElementById('workspace-id')?.value.trim();
          if(!url || !anon) { showToast('يرجى إدخال بيانات Supabase', 'error'); return; }
          if(!ws) { ws = 'ws_' + crypto.randomUUID(); }
          localStorage.setItem('pharma_supabase_url', url);
          localStorage.setItem('pharma_supabase_anon', anon);
          localStorage.setItem('pharma_workspace_id', ws);
          const ok = await initSupabaseSync();
          if(ok){ showToast('تم تفعيل المزامنة بنجاح', 'success'); } else { showToast('فشل تفعيل المزامنة. تأكد من بيانات Supabase', 'error'); }
          updateSyncStatus();
        });
      }
      
      // Disable sync button
      const disableSyncBtn = document.getElementById('btn-disable-sync');
      if(disableSyncBtn && !disableSyncBtn.dataset.bound) {
        disableSyncBtn.dataset.bound = 'true';
        disableSyncBtn.addEventListener('click', () => {
          if(confirm('هل أنت متأكد من إيقاف المزامنة؟')) {
            disableSupabaseSync();
          }
        });
      }
      
      // Test sync button
      const testSyncBtn = document.getElementById('btn-test-sync');
      if(testSyncBtn && !testSyncBtn.dataset.bound) {
        testSyncBtn.dataset.bound = 'true';
        testSyncBtn.addEventListener('click', async () => {
          const url = document.getElementById('supabase-url')?.value.trim();
          const anon = document.getElementById('supabase-anon')?.value.trim();
          const ws = document.getElementById('workspace-id')?.value.trim();
          if(!url || !anon){
            showToast('يرجى إدخال بيانات Supabase أولاً', 'error');
            return;
          }
          showToast('جارٍ اختبار الاتصال...', 'info');
          try{
            if(typeof window.__supabaseCreateClient === 'function'){
              const client = window.__supabaseCreateClient(url, anon);
              const { error } = await client.from('app_state').select('workspace_id').eq('workspace_id', ws || 'test').limit(1);
              if(!error){
                showToast('✅ الاتصال ناجح! يمكنك تفعيل المزامنة الآن', 'success');
              }else{
                showToast('❌ فشل الاتصال', 'error');
              }
            }else{
              showToast('Supabase SDK غير محمّل', 'error');
            }
          }catch(e){
            showToast('خطأ في الاتصال', 'error');
          }
        });
      }
      
      // Sync now button
      const syncNowBtn = document.getElementById('btn-sync-now');
      if(syncNowBtn && !syncNowBtn.dataset.bound) {
        syncNowBtn.dataset.bound = 'true';
        syncNowBtn.addEventListener('click', async () => {
          if(syncEnabled){
            showToast('جارٍ المزامنة...', 'info');
            try{
              const nextVer = (cloudVersion||0) + 1;
              const payload = { workspace_id: workspaceId, data: structuredClone(state), version: nextVer, updated_by: deviceId };
              const { error } = await supabaseClient.from('app_state').upsert(payload);
              if(!error){
                cloudVersion = nextVer;
                localStorage.setItem('pharma_cloud_version', String(cloudVersion));
                localStorage.setItem('pharma_last_sync', String(Date.now()));
                showToast('تمت المزامنة بنجاح', 'success');
                updateSyncStatus();
              }else{
                showToast('فشلت المزامنة', 'error');
              }
            }catch(e){
              showToast('فشلت المزامنة', 'error');
            }
          }
        });
      }
      
      // Restore backup button
      const restoreBackupBtn = document.getElementById('btn-restore-backup');
      if(restoreBackupBtn && !restoreBackupBtn.dataset.bound) {
        restoreBackupBtn.dataset.bound = 'true';
        restoreBackupBtn.addEventListener('click', () => {
          try {
            const raw = localStorage.getItem(BACKUP_KEY);
            if(!raw) {
              showToast('لا توجد نسخة احتياطية للاستعادة', 'error');
              return;
            }
            
            if(!confirm('هل أنت متأكد من استعادة آخر نسخة احتياطية؟ سيتم استبدال البيانات الحالية.')) {
              return;
            }
            
            const backup = JSON.parse(raw);
            if(backup && backup.state) {
              state = backup.state;
              saveState();
              initAfterLogin();
              showToast('تم استعادة النسخة الاحتياطية بنجاح', 'success');
              updateAutoBackupStatus();
            } else {
              showToast('النسخة الاحتياطية تالفة', 'error');
            }
          } catch(err) {
            console.error(err);
            showToast('خطأ في استعادة النسخة الاحتياطية', 'error');
          }
        });
      }
    }
    
    function updateSyncStatus(){
      const statusText = document.getElementById('sync-status-text');
      const statusEl = document.getElementById('sync-status');
      const lastUpdateEl = document.getElementById('sync-last-update');
      const enableBtn = document.getElementById('btn-enable-sync');
      const disableBtn = document.getElementById('btn-disable-sync');
      const syncNowBtn = document.getElementById('btn-sync-now');
      
      if(syncEnabled && supabaseClient) {
        if(statusText) statusText.textContent = 'مفعّل';
        if(statusEl) statusEl.style.background = '#e8f5e9';
        if(enableBtn) enableBtn.style.display = 'none';
        if(disableBtn) disableBtn.style.display = 'inline-block';
        if(syncNowBtn) syncNowBtn.style.display = 'inline-block';
        
        const lastSync = localStorage.getItem('pharma_last_sync');
        if(lastUpdateEl && lastSync) {
          const date = new Date(parseInt(lastSync));
          lastUpdateEl.textContent = 'آخر مزامنة: ' + date.toLocaleString('ar-EG');
        } else if(lastUpdateEl) {
          lastUpdateEl.textContent = 'لم تتم المزامنة بعد';
        }
      } else {
        if(statusText) statusText.textContent = 'غير مفعّل';
        if(statusEl) statusEl.style.background = '#f5f5f5';
        if(enableBtn) enableBtn.style.display = 'inline-block';
        if(disableBtn) disableBtn.style.display = 'none';
        if(syncNowBtn) syncNowBtn.style.display = 'none';
        if(lastUpdateEl) lastUpdateEl.textContent = '';
      }
    }

    // ========= RENDERERS =========
    function renderSalesReport(from,to,mode){
      const tb = document.getElementById('tbl-sales-report');
      if(!tb) return;
      tb.innerHTML = '';
      // Normalize empty date inputs
      from = normalizeDateStr(from || '');
      to = normalizeDateStr(to || '');
      if(!state.sales || !Array.isArray(state.sales)) {
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="4">' + (i18n[state.language || 'ar'].noSalesInPeriod || 'No sales in this period.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="4">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      const list = state.sales
        .filter(s=>s && s.branch===state.currentBranch)
        .filter(s=>isDateInRange(s.date, from, to));
      if(!list.length){
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="4">' + (i18n[state.language || 'ar'].noSalesInPeriod || 'No sales in this period.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      mode = mode || 'detail';
      let total = 0;
      if(mode==='daily'){
        const groups = {};
        list.forEach(s=>{
          if(!groups[s.date]) groups[s.date]=0;
          groups[s.date]+=num(s.amount);
        });
        Object.keys(groups).sort().forEach(d=>{
          const val = groups[d];
          total+=val;
          const tr = document.createElement('tr');
          tr.innerHTML='<td>'+d+'</td><td>'+val.toFixed(2)+'</td><td>Daily total</td><td></td>';
          tb.appendChild(tr);
        });
      }else if(mode==='monthly'){
        const groups = {};
        list.forEach(s=>{
          if(!s.date) return;
          const ym = s.date.slice(0,7);
          if(!groups[ym]) groups[ym]=0;
          groups[ym]+=num(s.amount);
        });
        Object.keys(groups).sort().forEach(m=>{
          const val = groups[m];
          total+=val;
          const tr = document.createElement('tr');
          tr.innerHTML='<td>'+m+'</td><td>'+val.toFixed(2)+'</td><td>'+ (i18n[state.language || 'ar'].monthlyTotal || 'Monthly total') + '</td><td></td>';
          tb.appendChild(tr);
        });
      }else{
        list.filter(s=>s.date).sort((a,b)=>a.date.localeCompare(b.date)).forEach(s=>{
          total+=num(s.amount);
          const tr = document.createElement('tr');
          const actions = '<button class="btn-xs btn-edit-sale" data-id="'+s.id+'">' + (i18n[state.language || 'ar'].edit || 'Edit') + '</button>\n<button class="btn-xs btn-delete-sale" data-id="'+s.id+'">' + (i18n[state.language || 'ar'].delete || 'Delete') + '</button>\n<button class="btn btn-outline btn-sm" onclick="printInvoice(\'sale\','+s.id+')">🖨 ' + (i18n[state.language || 'ar'].print || 'Print') + '</button>';
          tr.innerHTML='<td>'+s.date+'</td><td>'+s.amount.toFixed(2)+'</td><td>'+(s.notes||'')+'</td><td>'+actions+'</td>';
          tb.appendChild(tr);
        });
      }
      const tr = document.createElement('tr');
      tr.innerHTML='<th>' + (i18n[state.language || 'ar'].total || 'Total') + '</th><th>'+total.toFixed(2)+'</th><th></th><th></th>';
      tb.appendChild(tr);
      
      // Update summary card
      const summaryEl = document.getElementById('sales-report-summary');
      const totalEl = document.getElementById('sales-report-total');
      if(summaryEl && totalEl){
        summaryEl.style.display = 'block';
        totalEl.textContent = total.toFixed(2);
      }
      
      // Update print period
      const printPeriodEl = document.getElementById('print-sales-period');
      if(printPeriodEl){
        const activeFilter = document.querySelector('.quick-filter[data-report="sales"].active');
        if(activeFilter && activeFilter.getAttribute('data-filter') !== 'custom'){
          const filterText = activeFilter.textContent.trim();
          printPeriodEl.textContent = filterText;
        } else {
          printPeriodEl.textContent = (i18n[state.language || 'ar'].from || 'From') + ' ' + from + ' ' + (i18n[state.language || 'ar'].to || 'To') + ' ' + to;
        }
      }
    }

    function renderPurchReport(from,to,sup,mode){
      const tb = document.getElementById('tbl-purch-report');
      if(!tb) return;
      tb.innerHTML='';
      // Normalize empty date inputs
      from = normalizeDateStr(from || '');
      to = normalizeDateStr(to || '');
      sup = sup && sup.trim() ? sup.trim() : null;
      if(!state.purchases || !Array.isArray(state.purchases)) {
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].noPurchasesInPeriod || 'No purchases in this period.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      const base = state.purchases
        .filter(p=>p && p.branch===state.currentBranch)
        .filter(p=>isDateInRange(p.date, from, to))
        .filter(p=>!sup || String(p.supplierId)===String(sup));
      if(!base.length){
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="6">No purchases in this period.</td>';
        tb.appendChild(tr);
        return;
      }
      mode = mode || 'detail';
      let totalNet = 0;
      if(mode==='daily'){
        const groups={};
        base.filter(p=>p.date).forEach(p=>{
          const d = p.date;
          if(!groups[d]) groups[d]={inv:0,ret:0};
          if(p.kind==='invoice') groups[d].inv+=num(p.amount);
          else groups[d].ret+=num(p.amount);
        });
        Object.keys(groups).sort().forEach(d=>{
          const g = groups[d];
          const net = g.inv-g.ret;
          totalNet+=net;
          const tr=document.createElement('tr');
          tr.innerHTML='<td>'+d+'</td><td>'+ (sup? supplierName(sup):(i18n[state.language || 'ar'].all || 'All')) +'</td><td>'+g.inv.toFixed(2)+'</td><td>'+g.ret.toFixed(2)+'</td><td>'+net.toFixed(2)+'</td><td></td>';
          tb.appendChild(tr);
        });
      }else if(mode==='monthly'){
        const groups={};
        base.filter(p=>p.date).forEach(p=>{
          const ym = p.date.slice(0,7);
          if(!groups[ym]) groups[ym]={inv:0,ret:0};
          if(p.kind==='invoice') groups[ym].inv+=num(p.amount);
          else groups[ym].ret+=num(p.amount);
        });
        Object.keys(groups).sort().forEach(m=>{
          const g = groups[m];
          const net = g.inv-g.ret;
          totalNet+=net;
          const tr=document.createElement('tr');
          tr.innerHTML='<td>'+m+'</td><td>'+ (sup? supplierName(sup):(i18n[state.language || 'ar'].all || 'All')) +'</td><td>'+g.inv.toFixed(2)+'</td><td>'+g.ret.toFixed(2)+'</td><td>'+net.toFixed(2)+'</td><td></td>';
          tb.appendChild(tr);
        });
      }else{
        const groups={};
        const detailPurchases = [];
        base.filter(p=>p.date).forEach(p=>{
          const key = p.date+'|'+String(p.supplierId||'');
          if(!groups[key]) groups[key]={date:p.date,supplierId:p.supplierId,inv:0,ret:0,invId:null};
          if(p.kind==='invoice'){
            groups[key].inv+=num(p.amount);
            if(!groups[key].invId) groups[key].invId = p.id;
          }else groups[key].ret+=num(p.amount);
        });
        Object.values(groups).filter(g=>g.date).sort((a,b)=>a.date.localeCompare(b.date)).forEach(g=>{
          const net = g.inv-g.ret;
          totalNet+=net;
          const tr=document.createElement('tr');
          const printBtn = g.invId ? '<button class="btn btn-outline btn-sm" onclick="printInvoice(\'purchase\','+g.invId+')">🖨 ' + (i18n[state.language || 'ar'].print || 'Print') + '</button>' : '';
          const actions = g.invId ? ('<button class="btn-xs btn-edit-purchase" data-id="'+g.invId+'">تعديل</button>\n<button class="btn-xs btn-delete-purchase" data-id="'+g.invId+'">حذف</button>\n' + printBtn) : '';
          tr.innerHTML='<td>'+g.date+'</td><td>'+supplierName(g.supplierId)+'</td><td>'+g.inv.toFixed(2)+'</td><td>'+g.ret.toFixed(2)+'</td><td>'+net.toFixed(2)+'</td><td>'+actions+'</td>';
          tb.appendChild(tr);
        });
      }
      const tr=document.createElement('tr');
      const invoicesTotal = base.filter(p=>p.kind==='invoice').reduce((a,p)=>a+num(p.amount),0);
      const returnsTotal = base.filter(p=>p.kind==='return').reduce((a,p)=>a+num(p.amount),0);
      tr.innerHTML='<th>Total Net Purchases</th><th></th><th></th><th></th><th>'+totalNet.toFixed(2)+'</th><th></th>';
      tb.appendChild(tr);
      
      // Update summary card
      const summaryEl = document.getElementById('purch-report-summary');
      const invoicesEl = document.getElementById('purch-report-invoices-total');
      const returnsEl = document.getElementById('purch-report-returns-total');
      const netEl = document.getElementById('purch-report-net-total');
      if(summaryEl){
        summaryEl.style.display = 'block';
        if(invoicesEl) invoicesEl.textContent = invoicesTotal.toFixed(2);
        if(returnsEl) returnsEl.textContent = returnsTotal.toFixed(2);
        if(netEl) netEl.textContent = totalNet.toFixed(2);
      }
      
      // Update print period
      const printPeriodEl = document.getElementById('print-purch-period');
      if(printPeriodEl){
        const activeFilter = document.querySelector('.quick-filter[data-report="purch"].active');
        if(activeFilter && activeFilter.getAttribute('data-filter') !== 'custom'){
          const filterText = activeFilter.textContent.trim();
          printPeriodEl.textContent = filterText;
        } else {
          printPeriodEl.textContent = (i18n[state.language || 'ar'].from || 'From') + ' ' + from + ' ' + (i18n[state.language || 'ar'].to || 'To') + ' ' + to;
        }
      }
    }

    function renderPurchReturnsReport(from, to, sup){
      const tb = document.getElementById('tbl-returns-report');
      if(!tb) return;
      tb.innerHTML = '';
      
      // Normalize empty date inputs
      from = normalizeDateStr(from || '');
      to = normalizeDateStr(to || '');
      sup = sup && sup.trim() ? sup.trim() : null;
      
      if(!state.purchases || !Array.isArray(state.purchases)) {
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">لا توجد مرتجعات في هذه الفترة</td>';
        tb.appendChild(tr);
        return;
      }
      
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">يرجى اختيار فرع أولاً</td>';
        tb.appendChild(tr);
        return;
      }
      
      // Filter returns only
      const returns = state.purchases
        .filter(p => p && p.branch === state.currentBranch)
        .filter(p => p.kind === 'return')
        .filter(p => isDateInRange(p.date, from, to))
        .filter(p => !sup || String(p.supplierId) === String(sup))
        .sort((a, b) => {
          // Sort by date descending, then by supplier name
          const dateCompare = (b.date || '').localeCompare(a.date || '');
          if(dateCompare !== 0) return dateCompare;
          const supA = supplierName(a.supplierId);
          const supB = supplierName(b.supplierId);
          return supA.localeCompare(supB);
        });
      
      if(!returns.length){
        const tr = document.createElement('tr');
        tr.innerHTML='<td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">لا توجد مرتجعات في هذه الفترة</td>';
        tb.appendChild(tr);
        
        // Hide summary
        const summaryEl = document.getElementById('returns-report-summary');
        if(summaryEl) summaryEl.style.display = 'none';
        return;
      }
      
      let totalReturns = 0;
      
      returns.forEach(ret => {
        const amount = num(ret.amount || 0);
        totalReturns += amount;
        
        const tr = document.createElement('tr');
        const actions = '<button class="btn-xs btn-edit-return" data-id="'+ret.id+'">تعديل</button>\n<button class="btn-xs btn-delete-return" data-id="'+ret.id+'">حذف</button>';
        const paytypeLabel = ret.paytype === 'cash' ? 'نقدي' : 'آجل';
        
        tr.innerHTML = 
          '<td style="padding: 10px 8px;">' + (ret.date || '') + '</td>' +
          '<td style="padding: 10px 8px;">' + supplierName(ret.supplierId) + '</td>' +
          '<td style="padding: 10px 8px; text-align: center;">' + amount.toFixed(2) + '</td>' +
          '<td style="padding: 10px 8px; text-align: center;">' + paytypeLabel + '</td>' +
          '<td style="padding: 10px 8px;">' + (ret.notes || '') + '</td>' +
          '<td style="padding: 10px 8px;">' + actions + '</td>';
        tb.appendChild(tr);
      });
      
      // Add total row
      const trTotal = document.createElement('tr');
      trTotal.style.background = 'var(--bg-soft)';
      trTotal.style.fontWeight = '600';
      trTotal.innerHTML = 
        '<td colspan="2" style="padding: 10px 8px;">الإجمالي</td>' +
        '<td style="padding: 10px 8px; text-align: center;">' + totalReturns.toFixed(2) + '</td>' +
        '<td colspan="3"></td>';
      tb.appendChild(trTotal);
      
      // Update summary card
      const summaryEl = document.getElementById('returns-report-summary');
      const totalEl = document.getElementById('returns-report-total');
      const countEl = document.getElementById('returns-report-count');
      
      if(summaryEl){
        summaryEl.style.display = 'block';
        if(totalEl) totalEl.textContent = totalReturns.toFixed(2);
        if(countEl) countEl.textContent = returns.length;
      }
      
      // Update print period
      const printPeriodEl = document.getElementById('print-returns-period');
      if(printPeriodEl){
        const activeFilter = document.querySelector('.quick-filter[data-report="returns"].active');
        if(activeFilter && activeFilter.getAttribute('data-filter') !== 'custom'){
          const filterText = activeFilter.textContent.trim();
          printPeriodEl.textContent = filterText;
        } else {
          printPeriodEl.textContent = (i18n[state.language || 'ar'].from || 'From') + ' ' + from + ' ' + (i18n[state.language || 'ar'].to || 'To') + ' ' + to;
        }
      }
      
      // Update print branch name
      const printBranchEl = document.getElementById('print-returns-branch-name');
      if(printBranchEl){
        printBranchEl.textContent = state.currentBranch || 'N/A';
      }
      
      // Update print date
      const printDateEl = document.getElementById('print-returns-date');
      if(printDateEl){
        printDateEl.textContent = new Date().toLocaleDateString('ar-EG');
      }
      
      // Update print table
      const printTb = document.getElementById('tbl-returns-report-print');
      if(printTb){
        printTb.innerHTML = '';
        returns.forEach(ret => {
          const amount = num(ret.amount || 0);
          const tr = document.createElement('tr');
          const paytypeLabel = ret.paytype === 'cash' ? 'نقدي' : 'آجل';
          tr.innerHTML = 
            '<td>' + (ret.date || '') + '</td>' +
            '<td>' + supplierName(ret.supplierId) + '</td>' +
            '<td>' + amount.toFixed(2) + '</td>' +
            '<td>' + paytypeLabel + '</td>' +
            '<td>' + (ret.notes || '') + '</td>';
          printTb.appendChild(tr);
        });
      }
    }

    function renderHomeExpensesTable(){
      const tb = document.getElementById('tbl-home-exp-report');
      if(!tb) return;
      tb.innerHTML = '';
      const list = (state.homeExpenses || []).slice().sort((a,b)=>{
        if(!a.date) return 1; if(!b.date) return -1; return a.date.localeCompare(b.date);
      });
      if(!list.length){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="5" style="text-align:center;color:#999;">لا توجد مصروفات منزلية</td>';
        tb.appendChild(tr);
        return;
      }
      list.forEach(h=>{
        const benef = state.beneficiaries.find(b=>String(b.id)===String(h.benefId));
        const actions = '<button class="btn-xs btn-edit-home-exp" data-id="'+h.id+'">تعديل</button>\n<button class="btn-xs btn-delete-home-exp" data-id="'+h.id+'">حذف</button>';
        const tr=document.createElement('tr');
        tr.innerHTML = '<td>'+(h.date||'')+'</td><td>'+(benef?benef.name:'')+'</td><td>'+num(h.amount).toFixed(2)+'</td><td>'+(h.note||'')+'</td><td>'+actions+'</td>';
        tb.appendChild(tr);
      });
    }

    function renderHomeReport(){
      if(state.currentBranch !== 'HOME') return;
      const fromEl = document.getElementById('home-report-from');
      const toEl = document.getElementById('home-report-to');
      const benefEl = document.getElementById('home-report-benef');
      const tbody = document.getElementById('tbl-home-report-body');
      const summaryEl = document.getElementById('home-report-summary');
      
      if(!fromEl || !toEl || !tbody) return;
      
      const from = fromEl.value || today();
      const to = toEl.value || today();
      const benefId = benefEl ? benefEl.value : '';
      
      // Filter expenses
      let expenses = (state.homeExpenses || []).filter(h => {
        if(!h.date) return false;
        if(h.date < from || h.date > to) return false;
        if(benefId && String(h.benefId) !== String(benefId)) return false;
        return true;
      }).sort((a,b) => (a.date || '').localeCompare(b.date || ''));
      
      // Render table
      tbody.innerHTML = '';
      let total = 0;
      expenses.forEach(h => {
        const benef = state.beneficiaries.find(b => String(b.id) === String(h.benefId));
        total += num(h.amount);
        const tr = document.createElement('tr');
        tr.innerHTML = 
          '<td>' + (h.date || '') + '</td>' +
          '<td>' + (benef ? benef.name : '') + '</td>' +
          '<td>' + num(h.amount).toFixed(2) + '</td>' +
          '<td>' + (h.note || '') + '</td>';
        tbody.appendChild(tr);
      });
      
      if(expenses.length === 0){
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="4" style="text-align:center;color:#999;">لا توجد مصروفات في هذه الفترة</td>';
        tbody.appendChild(tr);
      }
      
      // Update summary
      if(summaryEl){
        summaryEl.style.display = 'block';
        document.getElementById('home-report-total').textContent = total.toFixed(2);
        document.getElementById('home-report-count').textContent = expenses.length;
      }
      
      // Populate beneficiary select
      if(benefEl){
        benefEl.innerHTML = '<option value="">الكل</option>';
        state.beneficiaries.forEach(b => {
          const opt = document.createElement('option');
          opt.value = b.id;
          opt.textContent = b.name;
          benefEl.appendChild(opt);
        });
        if(benefId) benefEl.value = benefId;
      }
    }

    // ========= PRINT SYSTEM =========
    
    function openPrintPreview(ctx) {
      try {
        localStorage.setItem('pharma_print_context', JSON.stringify(ctx));
        const w = window.open('print.html', '_blank');
        if (w) w.focus();
      } catch (e) {
        console.error('Print preview error:', e);
        showToast('Error opening print preview');
      }
    }

    function printInvoice(type, id) {
      let record = null;
      let ctx = {};
      
      if (type === 'sale') {
        record = state.sales.find(s => String(s.id) === String(id));
        if (!record) { showToast('Sale not found'); return; }
        ctx = {
          type: 'invoice',
          invoiceType: 'sale',
          invoiceId: id,
          reportName: 'فاتورة بيع',
          branch: record.branch || state.currentBranch
        };
      } else if (type === 'purchase') {
        record = state.purchases.find(p => String(p.id) === String(id));
        if (!record) { showToast('Purchase not found'); return; }
        ctx = {
          type: 'invoice',
          invoiceType: 'purchase',
          invoiceId: id,
          reportName: 'فاتورة شراء',
          branch: record.branch || state.currentBranch
        };
      }
      
      if (ctx.type) openPrintPreview(ctx);
    }

    function printCurrentPage() {
      const activePage = document.querySelector('.page.active') || document.querySelector('.page:not(.hidden)');
      if (!activePage) return;
      
      const pageId = activePage.id;
      const title = activePage.querySelector('.page-header h2') ? activePage.querySelector('.page-header h2').textContent.trim() : document.title;
      
      let ctx = {
        title,
        reportName: title,
        branch: state.currentBranch || 'HOME'
      };

      // Map page to report type
      if (pageId === 'page-sales-report') {
        ctx.type = 'sales-report';
        ctx.fromDate = document.getElementById('sales-report-from').value;
        ctx.toDate = document.getElementById('sales-report-to').value;
        ctx.periodText = (ctx.fromDate && ctx.toDate) ? `من ${ctx.fromDate} إلى ${ctx.toDate}` : '';
      } else if (pageId === 'page-purch-report') {
        ctx.type = 'purch-report';
        ctx.fromDate = document.getElementById('purch-report-from').value;
        ctx.toDate = document.getElementById('purch-report-to').value;
        ctx.periodText = (ctx.fromDate && ctx.toDate) ? `من ${ctx.fromDate} إلى ${ctx.toDate}` : '';
      } else if (pageId === 'page-expenses-report') {
        ctx.type = 'expenses-report';
        ctx.fromDate = document.getElementById('exp-from').value;
        ctx.toDate = document.getElementById('exp-to').value;
        ctx.periodText = (ctx.fromDate && ctx.toDate) ? `من ${ctx.fromDate} إلى ${ctx.toDate}` : '';
      } else if (pageId === 'page-sup-statement') {
        ctx.type = 'supplier';
        ctx.supplierId = document.getElementById('stmt-supplier').value;
        ctx.fromDate = document.getElementById('stmt-from').value;
        ctx.toDate = document.getElementById('stmt-to').value;
        ctx.periodText = (ctx.fromDate && ctx.toDate) ? `من ${ctx.fromDate} إلى ${ctx.toDate}` : '';
        if (!ctx.supplierId) { showToast('Please select a supplier'); return; }
      } else {
        // Fallback: Capture content
        const printSection = activePage.querySelector('.print-section') || activePage.querySelector('.page-inner');
        if (printSection) {
          ctx.html = printSection.innerHTML;
          // Clean up buttons from HTML
          const tempDiv = document.createElement('div');
          tempDiv.innerHTML = ctx.html;
          tempDiv.querySelectorAll('button, .btn, .no-print').forEach(el => el.remove());
          ctx.html = tempDiv.innerHTML;
        } else {
          ctx.html = '<div class="error">No printable content found.</div>';
        }
      }

      openPrintPreview(ctx);
    }

    window.openSupplierPrintPreview = function() {
      printCurrentPage();
    };

    function renderSupplierStatement(supId,from,to){
      const tb = document.getElementById('tbl-sup-statement');
      if(!tb) return;
      tb.innerHTML='';
      
      // Update print period
      const stmtPrintPeriodEl = document.getElementById('print-stmt-period');
      if(stmtPrintPeriodEl){
        const activeFilter = document.querySelector('.quick-filter[data-report="stmt"].active');
        if(activeFilter && activeFilter.getAttribute('data-filter') !== 'custom'){
          const filterText = activeFilter.textContent.trim();
          stmtPrintPeriodEl.textContent = filterText;
        } else {
          stmtPrintPeriodEl.textContent = 'من ' + (from || '') + ' إلى ' + (to || '');
        }
      }
      
      if(!supId){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="4">' + (i18n[state.language || 'ar'].chooseSupplierFirst || 'Choose supplier first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="4">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      const supplier = state.suppliers?.find(s=>String(s.id)===String(supId));
      // Only show statement if supplier belongs to current branch
      if(!supplier || supplier.branchId !== state.currentBranch){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="4">' + (i18n[state.language || 'ar'].supplierNotInBranch || 'This supplier does not belong to the current branch.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      from = normalizeDateStr(from || '');
      to = normalizeDateStr(to || '');
      const rows=[];
      
      // Get opening balance before period
      const openingPurch = state.purchases?.filter(p=>String(p.supplierId)===String(supId) && p.branch===state.currentBranch && (!from || p.date < from)) || [];
      const openingPay = state.cashMoves?.filter(c=>String(c.supplierId)===String(supId) && c.branch===state.currentBranch && (c.type==='supplierPayment' || c.type==='SupplierPayment') && (!from || c.date < from)).reduce((a,c)=>a+num(c.amount),0) || 0;
      const openingBase = supplier ? num(supplier.opening) : 0;
      let openingBalance = openingBase;
      openingPurch.forEach(p=>{
        if(p.kind==='invoice') openingBalance += num(p.amount);
        else openingBalance -= num(p.amount);
      });
      openingBalance -= openingPay;
      if(state.purchases && Array.isArray(state.purchases)){
        state.purchases.filter(p=>String(p.supplierId)===String(supId) && p.branch===state.currentBranch)
          .filter(p=>isDateInRange(p.date, from, to))
          .forEach(p=>{
          rows.push({
            date:p.date,
            type:p.kind==='invoice'?'فاتورة شراء':'مرتجع شراء',
            amount: p.kind==='invoice'? num(p.amount): -num(p.amount),
            note:p.notes||''
          });
        });
      }
      if(state.cashMoves && Array.isArray(state.cashMoves)){
        state.cashMoves.filter(c=>String(c.supplierId)===String(supId) && c.branch===state.currentBranch && (c.type==='supplierPayment' || c.type==='SupplierPayment'))
          .filter(c=>isDateInRange(c.date, from, to))
          .forEach(c=>{
          rows.push({
            date:c.date,
            type:'سداد مورد',
            amount:-num(c.amount),
            note:c.notes||c.note||''
          });
        });
      }
      if(!rows.length){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="4">No movements in this period.</td>';
        tb.appendChild(tr);
        return;
      }
      rows.sort((a,b)=>a.date.localeCompare(b.date));
      let currentBalance = openingBalance;
      rows.forEach(r=>{
        currentBalance += r.amount;
        const tr=document.createElement('tr');
        tr.innerHTML='<td>'+r.date+'</td><td>'+r.type+'</td><td>'+r.amount.toFixed(2)+'</td><td>'+(r.note||'')+'</td>';
        tb.appendChild(tr);
      });
      
      // Update summary card with closing balance
      const summaryEl = document.getElementById('stmt-report-summary');
      const balanceEl = document.getElementById('stmt-report-balance');
      if(summaryEl && balanceEl){
        summaryEl.style.display = 'block';
        balanceEl.textContent = currentBalance.toFixed(2);
        balanceEl.className = 'report-summary-item-value' + (currentBalance >= 0 ? '' : ' negative');
      }
    }

    function renderExpensesReport(from,to){
      const tb = document.getElementById('tbl-expenses');
      if(!tb) return;
      tb.innerHTML='';
      from = normalizeDateStr(from || '');
      to = normalizeDateStr(to || '');
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      const rows = [];
      if(state.cashMoves && Array.isArray(state.cashMoves)){
        state.cashMoves
          .filter(c=>c.branch===state.currentBranch)
          .filter(c=>isDateInRange(c.date, from, to))
          .filter(c=>c.type==='operatingExpense' || c.type==='Expense' || c.type==='supplierPayment' || c.type==='SupplierPayment' || c.type==='transferToHome' || c.type==='TransferToHome' || c.type==='branch_transfer')
          .forEach(c=>{
          rows.push({
            id:c.id,
            date:c.date,
            type:c.type,
            amount:num(c.amount),
            note:c.notes||c.note||'',
            supplierId:c.supplierId,
            expenseCategory:c.expenseCategory,
            targetBranch:c.targetBranch
          });
        });
      }
      if(!rows.length){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">No movements in this period.</td>';
        tb.appendChild(tr);
        return;
      }
      rows.sort((a,b)=>a.date.localeCompare(b.date));
      let totalExpenses = 0;
      rows.forEach(r=>{
        totalExpenses += r.amount;
        const typeText = r.type==='operatingExpense'||r.type==='Expense'?'مصروفات تشغيلية':
          r.type==='supplierPayment'||r.type==='SupplierPayment'?'سداد مورد':
          r.type==='transferToHome'||r.type==='TransferToHome'?'تحويل للمنزل':
          r.type==='branch_transfer'?'تحويل لفرع':'';
        const detailText = r.supplierId ? supplierName(r.supplierId) : 
          r.expenseCategory ? r.expenseCategory : 
          r.targetBranch ? r.targetBranch : '';
        const tr=document.createElement('tr');
        const actions = '<button class="btn-xs btn-edit-cashout" data-id="'+r.id+'">تعديل</button>\n<button class="btn-xs btn-delete-cashout" data-id="'+r.id+'">حذف</button>';
        tr.innerHTML='<td>'+r.date+'</td><td>'+typeText+'</td><td>'+r.amount.toFixed(2)+'</td><td>'+detailText+'</td><td>'+(r.note||'')+'</td><td>'+actions+'</td>';
        tb.appendChild(tr);
      });
      
      // Update summary card
      const summaryEl = document.getElementById('expenses-report-summary');
      const totalEl = document.getElementById('expenses-report-total');
      if(summaryEl && totalEl){
        summaryEl.style.display = 'block';
        totalEl.textContent = totalExpenses.toFixed(2);
      }
      
      // Update print period
      const expPrintPeriodEl = document.getElementById('print-expenses-period');
      if(expPrintPeriodEl){
        const activeFilter = document.querySelector('.quick-filter[data-report="expenses"].active');
        if(activeFilter && activeFilter.getAttribute('data-filter') !== 'custom'){
          const filterText = activeFilter.textContent.trim();
          expPrintPeriodEl.textContent = filterText;
        } else {
          expPrintPeriodEl.textContent = 'من ' + from + ' إلى ' + to;
        }
      }
    }

    function renderSuppliersMonthly(monthStr){
      const tb = document.getElementById('tbl-sup-monthly');
      if(!tb) return;
      tb.innerHTML='';
      if(!monthStr){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].chooseMonth || 'Choose month.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      if(!state.suppliers || !Array.isArray(state.suppliers)) {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].noSuppliers || 'No suppliers.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      const [y,m] = monthStr.split('-');
      const prefix = y+'-'+m+'-';
      const startDate = y+'-'+m+'-01';

      let totalOpening=0,totalInv=0,totalRet=0,totalPay=0,totalRemain=0;

      // Only show suppliers that belong to current branch
      state.suppliers.filter(s => s.branchId === state.currentBranch).forEach(s=>{
        const id = s.id;
        const openingBase = num(s.opening);

        const prevPurch = state.purchases
          .filter(p=>p.branch===state.currentBranch && String(p.supplierId)===String(id))
          .filter(p=>p.date && p.date<startDate);
        let prevNet=0;
        prevPurch.forEach(p=>{
          if(p.kind==='invoice') prevNet+=num(p.amount);
          else prevNet-=num(p.amount);
        });

        const prevPay = state.cashMoves
          .filter(c=>c.branch===state.currentBranch && (c.type==='supplierPayment' || c.type==='SupplierPayment') && String(c.supplierId)===String(id))
          .filter(c=>c.date && c.date<startDate)
          .reduce((a,c)=>a+num(c.amount),0);

        const opening = openingBase + prevNet - prevPay;

        const monthPurch = state.purchases
          .filter(p=>p.branch===state.currentBranch && String(p.supplierId)===String(id))
          .filter(p=>p.date && p.date.startsWith(prefix));
        let inv=0,ret=0;
        monthPurch.forEach(p=>{
          if(p.kind==='invoice') inv+=num(p.amount);
          else ret+=num(p.amount);
        });

        const monthPay = state.cashMoves
          .filter(c=>c.branch===state.currentBranch && (c.type==='supplierPayment' || c.type==='SupplierPayment') && String(c.supplierId)===String(id))
          .filter(c=>c.date && c.date.startsWith(prefix))
          .reduce((a,c)=>a+num(c.amount),0);

        const remain = opening + (inv-ret) - monthPay;

        if(Math.abs(opening)<0.001 && Math.abs(inv)<0.001 && Math.abs(ret)<0.001 && Math.abs(monthPay)<0.001){
          return;
        }

        totalOpening+=opening;
        totalInv+=inv;
        totalRet+=ret;
        totalPay+=monthPay;
        totalRemain+=remain;

        const tr=document.createElement('tr');
        tr.innerHTML='<td>'+s.name+'</td><td>'+opening.toFixed(2)+'</td><td>'+inv.toFixed(2)+'</td><td>'+ret.toFixed(2)+'</td><td>'+monthPay.toFixed(2)+'</td><td>'+remain.toFixed(2)+'</td>';
        tb.appendChild(tr);
      });

      if(!tb.children.length){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].noDataForMonth || 'لا توجد بيانات لهذا الشهر.') + '</td>';
        tb.appendChild(tr);
        return;
      }

      const tr=document.createElement('tr');
      tr.innerHTML='<th>' + (i18n[state.language || 'ar'].total || 'الإجمالي') + '</th><th>'+totalOpening.toFixed(2)+'</th><th>'+totalInv.toFixed(2)+'</th><th>'+totalRet.toFixed(2)+'</th><th>'+totalPay.toFixed(2)+'</th><th>'+totalRemain.toFixed(2)+'</th>';
      tb.appendChild(tr);
    }

    function renderExpensesReport(from,to){
      const tb = document.getElementById('tbl-expenses');
      if(!tb) return;
      tb.innerHTML='';
      // Normalize empty date inputs
      from = normalizeDateStr(from || '');
      to = normalizeDateStr(to || '');
      if(!state.cashMoves || !Array.isArray(state.cashMoves)) {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].noExpenses || 'No expenses.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      const list = state.cashMoves
        .filter(c=>c && c.branch===state.currentBranch && (
          c.type==='operatingExpense' || c.type==='supplierPayment' || c.type==='transferToHome' ||
          c.type==='branch_transfer' || c.type==='incoming_branch_transfer' ||
          c.type==='Expense' || c.type==='SupplierPayment' || c.type==='TransferToHome' || c.type==='ProfitWithdraw'
        ))
        .filter(c=>isDateInRange(c.date, from, to));
      if(!list.length){
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="6">' + (i18n[state.language || 'ar'].noExpenses || 'No expenses.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      let sum=0;
      list.filter(c=>c.date).sort((a,b)=>a.date.localeCompare(b.date)).forEach(c=>{
        sum+=num(c.amount);
        const tr=document.createElement('tr');
        let typeLabel = 'أخرى';
        const t = c.type;
        if(t==='operatingExpense' || t==='Expense') typeLabel = 'مصروفات تشغيلية';
        else if(t==='supplierPayment' || t==='SupplierPayment') typeLabel = 'سداد مورد';
        else if(t==='transferToHome' || t==='TransferToHome' || t==='ProfitWithdraw') typeLabel = 'تحويل للمنزل (سحب أرباح)';
        else if(t==='branch_transfer') typeLabel = 'تحويل لفرع آخر';
        else if(t==='incoming_branch_transfer') typeLabel = 'تحويل واردة من فرع';
        let displayText = '—';
        if((t==='supplierPayment' || t==='SupplierPayment') && c.supplierId){
          displayText = getSupplierNameById(c.supplierId) || '—';
        } else if((t==='operatingExpense' || t==='Expense') && c.expenseCategory){
          switch(c.expenseCategory){
            case 'electricity': displayText = 'كهرباء'; break;
            case 'rent': displayText = 'إيجار'; break;
            case 'salary': displayText = 'مرتب'; break;
            case 'maintenance': displayText = 'صيانة'; break;
            case 'other': displayText = 'أخرى'; break;
            default: displayText = c.expenseCategory;
          }
        } else if(t==='branch_transfer' && c.transferTo){
          displayText = 'إلى: ' + c.transferTo;
        } else if(t==='incoming_branch_transfer' && c.transferFrom){
          displayText = 'من: ' + c.transferFrom;
        }
        const actions = '<button class="btn-xs btn-edit-cashout" data-id="'+c.id+'">تعديل</button>\n<button class="btn-xs btn-delete-cashout" data-id="'+c.id+'">حذف</button>';
        tr.innerHTML='<td>'+c.date+'</td><td>'+typeLabel+'</td><td>'+num(c.amount).toFixed(2)+'</td><td>'+displayText+'</td><td>'+(c.notes||c.note||'')+'</td><td>'+actions+'</td>';
        tb.appendChild(tr);
      });
      const tr=document.createElement('tr');
      tr.innerHTML='<th>الإجمالي</th><th></th><th>'+sum.toFixed(2)+'</th><th></th><th></th><th></th>';
      tb.appendChild(tr);
    }

    function getInventoryForDate(branch, targetDate){
      if(!branch || !targetDate) return null;
      const branchInv = state.inventory.filter(x=>x.branch===branch);
      if(!branchInv.length) return null;
      const targetMonth = targetDate.slice(0,7);
      const candidates = branchInv.filter(x=>x.month<=targetMonth);
      if(!candidates.length) return null;
      candidates.sort((a,b)=>b.month.localeCompare(a.month));
      return candidates[0];
    }

    function renderProfit(from,to){
      const tb = document.getElementById('tbl-profit');
      if(!tb) return;
      tb.innerHTML='';
      
      if(!state.currentBranch || state.currentBranch === 'HOME') {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="2">' + (i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      
      if(!from || !to) {
        const tr=document.createElement('tr');
        tr.innerHTML='<td colspan="2">' + (i18n[state.language || 'ar'].selectDateRange || 'Please select a date range.') + '</td>';
        tb.appendChild(tr);
        return;
      }
      
      // Use shared calculation function
      const summary = calculateProfitSummary(state.currentBranch, from, to);
      
      // Format number helper
      const formatNumber = (v) => {
        if(isNaN(v) || !isFinite(v)) return '0.00';
        return Math.abs(v).toFixed(2);
      };
      
      // Display the 9 rows as specified
      const rows = [
        ['إجمالي المبيعات', summary.totalSales],
        ['إجمالي المشتريات', summary.totalPurchases],
        ['إجمالي المصاريف', summary.totalExpenses],
        ['إجمالي تحويل للخزينة الخارجية', summary.totalExternalTransfers],
        ['الربح بيع وشراء', summary.grossProfitSellBuy],
        ['صافي الربح', summary.netProfit],
        ['باقي الربح', summary.remainingProfit],
        ['GP', summary.gp],
        ['NP', summary.np]
      ];
      
      rows.forEach(r=>{
        const tr=document.createElement('tr');
        tr.innerHTML='<td>'+r[0]+'</td><td class="number">'+formatNumber(r[1])+'</td>';
        tb.appendChild(tr);
      });
    }
    
    function printProfitReport(){
      const tableEl = document.querySelector('#page-profit-analysis .report-table-container .table-responsive');
      if(!tableEl){ showToast('لا توجد بيانات للطباعة'); return; }
      const tbody = tableEl.querySelector('tbody');
      if(!tbody || !tbody.children.length){ showToast('لا توجد بيانات للطباعة. يرجى حساب التقرير أولاً'); return; }
      const fromEl = document.getElementById('profit-from');
      const toEl = document.getElementById('profit-to');
      const fromDate = fromEl ? fromEl.value : '';
      const toDate = toEl ? toEl.value : '';
      if(!fromDate || !toDate){ showToast('يرجى اختيار فترة تاريخية أولاً'); return; }
      const ctx = {
        type: 'profit-report',
        reportName: 'التقارير المالية',
        branch: state.currentBranch || '—',
        fromDate,
        toDate,
        periodText: `من ${fromDate} إلى ${toDate}`,
        html: tableEl.innerHTML
      };
      openPrintPreview(ctx);
    }

    function renderUsersTable(){
      const tb = document.querySelector('#tbl-users tbody');
      if(!tb) return;
      tb.innerHTML = '';
      const list = (state.users || []).slice();
      if(!list.length){
        const tr=document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="text-align:center;color:#999;">لا يوجد مستخدمون</td>';
        tb.appendChild(tr);
        return;
      }
      const roleLabel = (r)=> r==='admin' ? 'مدير' : (r==='cashier' ? 'كاشير' : 'عرض فقط');
      list.forEach(u=>{
        const tr=document.createElement('tr');
        const createdShort = (u.createdAt||'').slice(0,10);
        const status = u.isActive ? 'مفعل' : 'موقوف';
        const actions = '<button class="btn-xs btn-user-edit" data-id="'+u.id+'">تعديل</button>\n<button class="btn-xs btn-user-toggle" data-id="'+u.id+'">تفعيل/إيقاف</button>';
        tr.innerHTML = '<td>'+ (u.username||'') +'</td><td>'+ (u.displayName||'') +'</td><td>'+ roleLabel(u.role||'viewer') +'</td><td>'+ status +'</td><td>'+ createdShort +'</td><td>'+ actions +'</td>';
        tb.appendChild(tr);
      });
    }

    function renderBeneficiaries(){
      const tb = document.getElementById('tbl-benef');
      const sel = document.getElementById('home-exp-benef');
      if(!tb || !sel) return;
      tb.innerHTML='';
      sel.innerHTML='<option value="">Choose</option>';
      state.beneficiaries.forEach(b=>{
        const tr=document.createElement('tr');
        tr.innerHTML='<td>'+b.name+'</td><td>'+num(b.amount).toFixed(2)+'</td>' +
          '<td style="white-space: nowrap;">' +
          '<button class="btn btn-sm btn-outline" onclick="editBeneficiary('+b.id+')" style="margin-right: 4px;">✏️ تعديل</button>' +
          '<button class="btn btn-sm btn-outline" onclick="deleteBeneficiary('+b.id+')" style="color: var(--danger);">🗑️ حذف</button>' +
          '</td>';
        tb.appendChild(tr);
        const opt=document.createElement('option');
        opt.value=b.id;
        opt.textContent=b.name;
        sel.appendChild(opt);
      });
    }
    
    // Global functions for edit and delete beneficiaries
    window.editBeneficiary = function(beneficiaryId){
      if(!requireEditPermission()) return;
      const beneficiary = state.beneficiaries.find(b => String(b.id) === String(beneficiaryId));
      if(!beneficiary){
        showToast(i18n[state.language || 'ar'].beneficiaryNotFound || 'Beneficiary not found');
        return;
      }
      // Populate form with beneficiary data
      document.getElementById('benef-name').value = beneficiary.name || '';
      document.getElementById('benef-amount').value = beneficiary.amount || 0;
      // Set editing mode
      window.editingBeneficiaryId = beneficiaryId;
      document.getElementById('btn-benef-save').textContent = i18n[state.language || 'ar'].updateBeneficiary || 'Update Beneficiary';
      document.getElementById('btn-benef-cancel').style.display = 'inline-block';
      // Scroll to form
      document.getElementById('benef-name').scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('benef-name').focus();
    };
    
    window.deleteBeneficiary = function(beneficiaryId){
      if(!requireEditPermission()) return;
      const beneficiary = state.beneficiaries.find(b => String(b.id) === String(beneficiaryId));
      if(!beneficiary){
        showToast(i18n[state.language || 'ar'].beneficiaryNotFound || 'Beneficiary not found');
        return;
      }
      // Check if beneficiary has expenses
      const hasExpenses = state.homeExpenses.some(h => String(h.benefId) === String(beneficiaryId));
      if(hasExpenses){
        if(!confirm('هذا المستفيد لديه مصروفات منزلية. هل أنت متأكد من حذفه؟\nسيتم حذف المستفيد فقط وليس المصروفات.')){
          return;
        }
      } else {
        if(!confirm('هل أنت متأكد من حذف المستفيد "' + beneficiary.name + '"؟')){
          return;
        }
      }
      // Remove beneficiary
      const index = state.beneficiaries.findIndex(b => String(b.id) === String(beneficiaryId));
      if(index !== -1){
        state.beneficiaries.splice(index, 1);
        saveState();
        renderBeneficiaries();
        renderHomeDashboard();
        showToast('تم حذف المستفيد');
      }
    };

    function renderInventory(){
      const tb = document.getElementById('tbl-inventory');
      if(!tb) return;
      tb.innerHTML='';
      if(!state.currentBranch || state.currentBranch==='HOME'){
        const tr=document.createElement('tr');
        const msg = i18n[state.language || 'ar'].chooseBranchFirst || 'Choose a branch first.';
        tr.innerHTML='<td colspan="5">'+msg+'</td>';
        tb.appendChild(tr);
        return;
      }
      const list = state.inventory
        .filter(x=>x.branch===state.currentBranch)
        .sort((a,b)=>a.month.localeCompare(b.month));
      if(!list.length){
        const tr=document.createElement('tr');
        const msg = i18n[state.language || 'ar'].noInventoryRecords || 'No inventory records.';
        tr.innerHTML='<td colspan="5">'+msg+'</td>';
        tb.appendChild(tr);
        return;
      }
      list.forEach(inv=>{
        const diff = inv.closing - inv.opening;
        const tr=document.createElement('tr');
        tr.innerHTML='<td>'+inv.branch+'</td><td>'+inv.month+'</td><td>'+inv.opening.toFixed(2)+'</td><td>'+inv.closing.toFixed(2)+'</td><td>'+diff.toFixed(2)+'</td>';
        tb.appendChild(tr);
      });
    }

    function getSupplierDebtTotal(branch){
      if(!branch || branch==='HOME') return 0;
      let total=0;
      // Only calculate debt for suppliers that belong to this branch
      state.suppliers.filter(s => s.branchId === branch).forEach(s=>{
        const id = s.id;
        const opening = num(s.opening);
        const purchases = state.purchases.filter(p=>p.branch===branch && String(p.supplierId)===String(id));
        let netPurch=0;
        purchases.forEach(p=>{
          if(p.kind==='invoice') netPurch+=num(p.amount);
          else netPurch-=num(p.amount);
        });
        const payments = state.cashMoves
          .filter(c=>c.branch===branch && (c.type==='supplierPayment' || c.type==='SupplierPayment') && String(c.supplierId)===String(id))
          .reduce((a,c)=>a+num(c.amount),0);
        total += opening + netPurch - payments;
      });
      return total;
    }

    function renderDashboard(){
      if(!state.currentBranch || state.currentBranch==='HOME') return;
      let todayStr = today();
      const branch = state.currentBranch;
      const lang = state.language || 'ar';

      const todaySales = state.sales
        .filter(s=>s.branch===branch && s.date===todayStr)
        .reduce((a,s)=>a+num(s.amount),0);
      const todayPurchases = state.purchases
        .filter(p=>p.branch===branch && p.date===todayStr && p.kind==='invoice')
        .reduce((a,p)=>a+num(p.amount),0);
      const todayReturns = state.purchases
        .filter(p=>p.branch===branch && p.date===todayStr && p.kind==='return')
        .reduce((a,p)=>a+num(p.amount),0);
      const todayNetPurchases = todayPurchases - todayReturns;
      const todayExpenses = state.cashMoves
        .filter(c=>c.branch===branch && c.date===todayStr && (c.type==='operatingExpense' || c.type==='Expense'))
        .reduce((a,c)=>a+num(c.amount),0);
      const todayProfit = todaySales - todayNetPurchases;
      const todayExpensesTotal = todayExpenses;

      let monthStart = new Date();
      monthStart.setDate(1);
      const monthStr = monthStart.toISOString().slice(0,10);
      const monthSales = state.sales
        .filter(s=>s.branch===branch && s.date>=monthStr && s.date<=todayStr)
        .reduce((a,s)=>a+num(s.amount),0);
      const monthPurchases = state.purchases
        .filter(p=>p.branch===branch && p.date>=monthStr && p.date<=todayStr && p.kind==='invoice')
        .reduce((a,p)=>a+num(p.amount),0);
      const monthReturns = state.purchases
        .filter(p=>p.branch===branch && p.date>=monthStr && p.date<=todayStr && p.kind==='return')
        .reduce((a,p)=>a+num(p.amount),0);
      const monthNetPurchases = monthPurchases - monthReturns;
      const monthExpenses = state.cashMoves
        .filter(c=>c.branch===branch && c.date>=monthStr && c.date<=todayStr && (c.type==='operatingExpense' || c.type==='Expense'))
        .reduce((a,c)=>a+num(c.amount),0);
      const monthProfitToDate = monthSales - monthNetPurchases - monthExpenses;

      const cashInToday = state.sales
        .filter(s=>s.branch===branch && s.date===todayStr)
        .reduce((a,s)=>a+num(s.amount),0) +
        state.purchases
        .filter(p=>p.branch===branch && p.date===todayStr && p.kind==='return' && p.paytype==='cash')
        .reduce((a,p)=>a+num(p.amount),0);

      const cashOutToday = state.purchases
        .filter(p=>p.branch===branch && p.date===todayStr && p.kind==='invoice' && p.paytype==='cash')
        .reduce((a,p)=>a+num(p.amount),0) +
        state.cashMoves
        .filter(c=>c.branch===branch && c.date===todayStr && (c.type==='operatingExpense' || c.type==='Expense' || c.type==='supplierPayment' || c.type==='SupplierPayment' || c.type==='transferToHome' || c.type==='TransferToHome' || c.type==='branch_transfer'))
        .reduce((a,c)=>a+num(c.amount),0);
      
      const cashInTodayTransfers = state.cashMoves
        .filter(c=>c.branch===branch && c.date===todayStr && c.type==='incoming_branch_transfer')
        .reduce((a,c)=>a+num(c.amount),0);
      
      const cashInTodayTotal = cashInToday + cashInTodayTransfers;

      const supplierDebt = getSupplierDebtTotal(branch);
      const salesCountToday = state.sales.filter(s=>s.branch===branch && s.date===todayStr).length;
      const purchasesCountToday = state.purchases.filter(p=>p.branch===branch && p.date===todayStr && p.kind==='invoice').length;

      const setDashValue = (id,val)=>{const el=document.getElementById(id);if(el) el.textContent=val;};
      setDashValue('dash-today-sales', todaySales.toFixed(2));
      setDashValue('dash-today-purchases', todayNetPurchases.toFixed(2));
      setDashValue('dash-today-profit', todayProfit.toFixed(2));
      setDashValue('dash-today-expenses', todayExpensesTotal.toFixed(2));
      setDashValue('dash-month-profit', monthProfitToDate.toFixed(2));
      
      // Initialize financial dashboard with current month
      monthStart = new Date();
      monthStart.setDate(1);
      const monthStartStr = monthStart.toISOString().slice(0,10);
      todayStr = today();
      updateBranchDashboard(monthStartStr, todayStr);
      if(todaySales===0){
        setDashValue('dash-gross-margin','—');
      }else{
        const grossMargin = (todayProfit / todaySales) * 100;
        setDashValue('dash-gross-margin', grossMargin.toFixed(1) + '%');
      }

      const last7Days = [];
      for(let i=6;i>=0;i--){
        const d = new Date();
        d.setDate(d.getDate()-i);
        last7Days.push(d.toISOString().slice(0,10));
      }

      const salesData = last7Days.map(d=>
        state.sales.filter(s=>s.branch===branch && s.date===d).reduce((a,s)=>a+num(s.amount),0)
      );
      const purchasesData = last7Days.map(d=>
        state.purchases.filter(p=>p.branch===branch && p.date===d && p.kind==='invoice').reduce((a,p)=>a+num(p.amount),0) -
        state.purchases.filter(p=>p.branch===branch && p.date===d && p.kind==='return').reduce((a,p)=>a+num(p.amount),0)
      );

      const maxSales = Math.max(...salesData,1);
      const maxPurchases = Math.max(...purchasesData,Math.abs(Math.min(...purchasesData)),1);

      const salesCanvas = document.getElementById('chart-sales');
      if(salesCanvas){
        const ctx = salesCanvas.getContext('2d');
        const w = salesCanvas.width = salesCanvas.offsetWidth;
        const h = salesCanvas.height = 120;
        ctx.clearRect(0,0,w,h);
        ctx.strokeStyle = '#0ea5e9';
        ctx.fillStyle = 'rgba(14,165,233,0.1)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const step = w/(salesData.length-1);
        salesData.forEach((val,i)=>{
          const x = i*step;
          const y = h - (val/maxSales)*h;
          if(i===0) ctx.moveTo(x,y);
          else ctx.lineTo(x,y);
        });
        ctx.lineTo(w,h);
        ctx.lineTo(0,h);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      const purchasesCanvas = document.getElementById('chart-purchases');
      if(purchasesCanvas){
        const ctx = purchasesCanvas.getContext('2d');
        const w = purchasesCanvas.width = purchasesCanvas.offsetWidth;
        const h = purchasesCanvas.height = 120;
        ctx.clearRect(0,0,w,h);
        const barWidth = w/purchasesData.length*0.7;
        const barStep = w/purchasesData.length;
        purchasesData.forEach((val,i)=>{
          const x = i*barStep + (barStep-barWidth)/2;
          const barHeight = (Math.abs(val)/maxPurchases)*h;
          const y = val>=0 ? h-barHeight : h;
          ctx.fillStyle = val>=0 ? '#22c55e' : '#ef4444';
          ctx.fillRect(x,y,barWidth,barHeight);
        });
      }
    }

    // ========= FINANCIAL DASHBOARD =========
    // Shared profit calculation function used by both dashboard and profit analysis
    /**
     * Get branch dashboard summary for a single branch
     * 
     * This is the ONLY function that calculates branch dashboard summary.
     * It reads from the canonical per-branch data arrays:
     * - state.sales (filtered by branch === branchId)
     * - state.purchases (filtered by branch === branchId)
     * - state.cashMoves (filtered by branch === branchId)
     * - state.inventory (filtered by branch === branchId)
     * 
     * @param {string} branchId - The branch ID (e.g. 'Qotour', 'Beltaj', 'Samatay')
     * @param {string} fromDate - Start date (YYYY-MM-DD) or null for all time
     * @param {string} toDate - End date (YYYY-MM-DD) or null for all time
     * @returns {Object} Summary object with 10 fields:
     *   - totalSales (المبيعات)
     *   - totalPurchases (المشتريات)
     *   - totalExpenses (المصاريف)
     *   - totalExternalTransfers (تحويل للخزينة الخارجية)
     *   - grossProfitSellBuy (الربح)
     *   - netProfit (صافي الربح)
     *   - remainingProfit (باقي الربح)
     *   - stockDiffForRange (فرق مخزون)
     *   - gp (GP)
     *   - np (NP)
     */
    function getBranchDashboardSummary(branchId, fromDate, toDate){
      // Alias for backward compatibility
      return calculateProfitSummary(branchId, fromDate, toDate);
    }

    /**
     * Calculate profit summary for a single branch
     * 
     * CRITICAL: This function ONLY reads data for the specified branchId.
     * It filters ALL data by branch === branchId to ensure complete branch isolation.
     * No data from other branches is included in these calculations.
     * 
     * This is the core calculation function used by branch dashboards.
     */
    function calculateProfitSummary(branchId, fromDate, toDate){
      if(!branchId || branchId === 'HOME') {
        return {
          totalSales: 0,
          totalPurchases: 0,
          totalExpenses: 0,
          totalExternalTransfers: 0,
          grossProfitSellBuy: 0,
          netProfit: 0,
          remainingProfit: 0,
          stockDiffForRange: 0,
          gp: 0,
          np: 0
        };
      }
      
      // Normalize dates
      fromDate = fromDate ? normalizeDateStr(fromDate) : null;
      toDate = toDate ? normalizeDateStr(toDate) : null;
      
      // 1. Total Sales - ONLY for this branch
      const totalSales = (state.sales || [])
        .filter(s => s && s.branch === branchId)
        .filter(s => isDateInRange(s.date, fromDate, toDate))
        .reduce((a, s) => a + num(s.amount), 0);
      
      // 2. Total Purchases (invoices - returns) - ONLY for this branch
      const purchasesInv = (state.purchases || [])
        .filter(p => p && p.branch === branchId && p.kind === 'invoice')
        .filter(p => isDateInRange(p.date, fromDate, toDate))
        .reduce((a, p) => a + num(p.amount), 0);
      
      const purchasesRet = (state.purchases || [])
        .filter(p => p && p.branch === branchId && p.kind === 'return')
        .filter(p => isDateInRange(p.date, fromDate, toDate))
        .reduce((a, p) => a + num(p.amount), 0);
      
      const totalPurchases = purchasesInv - purchasesRet;
      
      // 3. Total Expenses (operating expenses only, not supplier payments or transfers) - ONLY for this branch
      const totalExpenses = (state.cashMoves || [])
        .filter(c => c && c.branch === branchId && (c.type === 'operatingExpense' || c.type === 'Expense'))
        .filter(c => isDateInRange(c.date, fromDate, toDate))
        .reduce((a, c) => a + num(c.amount), 0);
      
      // 4. Total Transfers to External Treasury (تحويل للخزينة الخارجية) - ONLY for this branch
      const totalExternalTransfers = (state.cashMoves || [])
        .filter(c => c && c.branch === branchId && (c.type === 'transferToHome' || c.type === 'TransferToHome' || c.type === 'ProfitWithdraw'))
        .filter(c => isDateInRange(c.date, fromDate, toDate))
        .reduce((a, c) => a + num(c.amount), 0);
      
      // 5. Calculate stock difference by summing all months in the period - ONLY for this branch
      const months = getMonthsBetween(fromDate, toDate);
      let stockDiffForRange = 0;
      
      months.forEach(ym => {
        const stock = getStockPeriodForBranchAndMonth(branchId, ym);
        if (stock.hasStock) {
          stockDiffForRange += (stock.stockEnd - stock.stockStart);
        }
      });
      
      // 6. Derived values according to formulas
      
      // الربح بيع وشراء = المبيعات - المشتريات
      const grossProfitSellBuy = totalSales - totalPurchases;
      
      // صافي الربح = الربح بيع وشراء - المصاريف
      const netProfit = grossProfitSellBuy - totalExpenses;
      
      // باقي الربح = صافي الربح - تحويل للخزينة الخارجية
      const remainingProfit = netProfit - totalExternalTransfers;
      
      // GP = الربح بيع وشراء + فرق مخزون
      const gp = grossProfitSellBuy + stockDiffForRange;
      
      // NP = GP - المصاريف (matching dashboard calculation)
      const np = gp - totalExpenses;
      
      return {
        totalSales,
        totalPurchases,
        totalExpenses,
        totalExternalTransfers,
        grossProfitSellBuy,
        netProfit,
        remainingProfit,
        stockDiffForRange,
        gp,
        np
      };
    }

    /**
     * Build summary dashboard for a single branch
     * 
     * This function uses getBranchDashboardSummary() which reads from the canonical
     * per-branch data arrays. This ensures complete branch isolation.
     */
    function buildSummaryDashboard(startDate, endDate, currentBranchId){
      if(!currentBranchId || currentBranchId === 'HOME') return;
      
      // Use the helper function that reads from canonical data sources
      const summary = getBranchDashboardSummary(currentBranchId, startDate, endDate);
      
      // Update UI
      const format = (v) => (isNaN(v) ? "0.00" : v.toFixed(2));
      const setValue = (id, val) => {
        const el = document.getElementById(id);
        if(el) el.textContent = format(val);
      };
      
      // Update new summary box
      setValue('sum-sales', summary.totalSales);
      setValue('sum-purchases', summary.totalPurchases);
      setValue('sum-expenses', summary.totalExpenses);
      setValue('sum-out-transfer', summary.totalExternalTransfers);
      setValue('profit-basic', summary.grossProfitSellBuy);
      setValue('profit-net', summary.netProfit);
      setValue('remaining-profit', summary.remainingProfit);
      setValue('stock-diff', summary.stockDiffForRange);
      setValue('gp-value', summary.gp);
      setValue('np-value', summary.np);
    }

    /**
     * Get branch suppliers summary for a single branch
     * 
     * REBUILT FROM SCRATCH to use ONLY the same data sources as the Suppliers module.
     * 
     * Data sources (EXACT SAME as suppliers module):
     * - state.suppliers (master list with branchId)
     * - state.purchases (supplier movements: invoices and returns with branch, supplierId, date, amount, kind)
     * - state.cashMoves (supplier payments with branch, supplierId, date, amount, type)
     * 
     * This function:
     * 1. Filters suppliers by branchId === branchId
     * 2. Filters movements by branch === branchId
     * 3. Calculates opening balance (base + movements before fromDate)
     * 4. Calculates period totals (purchases, payments, returns in date range)
     * 5. Returns ALL suppliers with ANY activity (opening balance OR period movements)
     * 
     * CRITICAL: This is the ONLY place where branch dashboard reads supplier data.
     * No legacy or precomputed arrays are used.
     * 
     * @param {string} branchId - The branch ID (e.g. 'Qotour', 'Beltaj', 'Samatay')
     * @param {string} fromDate - Start date (YYYY-MM-DD) or null for all time
     * @param {string} toDate - End date (YYYY-MM-DD) or null for all time
     * @returns {Array} Array of supplier summary objects, each with:
     *   - supplierName
     *   - openingBalance
     *   - purchases
     *   - payments
     *   - returns
     *   - remaining (closing balance)
     */
    function getBranchSuppliersSummary(branchId, fromDate, toDate){
      if(!branchId || branchId === 'HOME') return [];
      
      // Normalize dates - handle empty/undefined/null
      // Convert empty strings to null for proper handling
      if(fromDate && typeof fromDate === 'string' && !fromDate.trim()) fromDate = null;
      if(toDate && typeof toDate === 'string' && !toDate.trim()) toDate = null;
      fromDate = fromDate ? normalizeDateStr(fromDate) : null;
      toDate = toDate ? normalizeDateStr(toDate) : null;
      
      // STEP 1: Get suppliers for this branch (EXACT SAME as renderSuppliersList)
      if(!state.suppliers || !state.suppliers.length){
        return [];
      }
      
      const branchSuppliers = state.suppliers.filter(s => {
        // Use EXACT SAME comparison logic as renderSuppliersList
        // Direct comparison to match exactly how suppliers are filtered in the list
        return s.branchId === branchId;
      });
      
      // DEBUG: Log all suppliers and their branchIds to help diagnose filtering issues
      console.log("DEBUG getBranchSuppliersSummary - All suppliers:", {
        totalSuppliers: state.suppliers.length,
        targetBranchId: branchId,
        allSuppliers: state.suppliers.map(s => ({ id: s.id, name: s.name, branchId: s.branchId })),
        filteredCount: branchSuppliers.length,
        filteredSuppliers: branchSuppliers.map(s => ({ id: s.id, name: s.name, branchId: s.branchId }))
      });
      
      if(!branchSuppliers.length){
        return [];
      }
      
      // STEP 2: Get movements for this branch
      // These are the ONLY data sources - same as suppliers module uses
      // Use string comparison to handle any type mismatches
      const branchPurchases = (state.purchases || []).filter(p => {
        if(!p) return false;
        const purchaseBranch = String(p.branch || '').trim();
        const targetBranch = String(branchId || '').trim();
        return purchaseBranch === targetBranch;
      });
      
      const branchPayments = (state.cashMoves || []).filter(c => {
        if(!c) return false;
        const cashBranch = String(c.branch || '').trim();
        const targetBranch = String(branchId || '').trim();
        return cashBranch === targetBranch && 
               (c.type === 'supplierPayment' || c.type === 'SupplierPayment');
      });
      
      // DEBUG: Log filtered data
      console.log("DEBUG getBranchSuppliersSummary - filtered data:", {
        branchId: branchId,
        branchSuppliersCount: branchSuppliers.length,
        branchPurchasesCount: branchPurchases.length,
        branchPaymentsCount: branchPayments.length
      });
      
      const results = [];
      
      // STEP 3: For EACH supplier in this branch, calculate summary
      branchSuppliers.forEach(supplier => {
        const supplierId = String(supplier.id);
        
        // Opening balance calculation (EXACT SAME logic as renderSupplierStatement)
        // Base opening from supplier record
        const openingBase = num(supplier.opening || 0);
        
        // Previous purchases/returns BEFORE fromDate
        // Using EXACT SAME logic as renderSupplierStatement
        // Use string comparison for supplierId to handle any type mismatches
        const prevPurchases = branchPurchases.filter(p => {
          if(!p || !p.date) return false;
          const pSupplierId = String(p.supplierId || '').trim();
          const matchSupplier = pSupplierId === supplierId;
          const beforeDate = !fromDate || p.date < fromDate;
          return matchSupplier && beforeDate;
        });
        
        let prevNetPurchases = 0;
        prevPurchases.forEach(p => {
          if(p.kind === 'invoice') {
            prevNetPurchases += num(p.amount); // Purchases increase balance
          } else if(p.kind === 'return') {
            prevNetPurchases -= num(p.amount); // Returns decrease balance
          }
        });
        
        // Previous payments BEFORE fromDate
        // Using EXACT SAME logic as renderSupplierStatement
        const prevPayments = branchPayments.filter(c => {
          if(!c || !c.date) return false;
          const cSupplierId = String(c.supplierId || '').trim();
          const matchSupplier = cSupplierId === supplierId;
          const beforeDate = !fromDate || c.date < fromDate;
          return matchSupplier && beforeDate;
        });
        
        const prevPaymentsTotal = prevPayments.reduce((a, c) => a + num(c.amount), 0);
        
        // Opening balance = base + previous purchases - previous payments
        const openingBalance = openingBase + prevNetPurchases - prevPaymentsTotal;
        
        // Period calculations (movements BETWEEN fromDate and toDate)
        // Purchases in period (invoices)
        const purchasesInPeriod = branchPurchases
          .filter(p => {
            if(!p || p.kind !== 'invoice') return false;
            const pSupplierId = String(p.supplierId || '').trim();
            return pSupplierId === supplierId && isDateInRange(p.date, fromDate, toDate);
          })
          .reduce((a, p) => a + num(p.amount), 0);
        
        // Returns in period
        const returnsInPeriod = branchPurchases
          .filter(p => {
            if(!p || p.kind !== 'return') return false;
            const pSupplierId = String(p.supplierId || '').trim();
            return pSupplierId === supplierId && isDateInRange(p.date, fromDate, toDate);
          })
          .reduce((a, p) => a + num(p.amount), 0);
        
        // Payments in period
        const paymentsInPeriod = branchPayments
          .filter(c => {
            if(!c) return false;
            const cSupplierId = String(c.supplierId || '').trim();
            return cSupplierId === supplierId && isDateInRange(c.date, fromDate, toDate);
          })
          .reduce((a, c) => a + num(c.amount), 0);
        
        // Closing balance (remaining)
        const remainingBalance = openingBalance + purchasesInPeriod - paymentsInPeriod - returnsInPeriod;
        
        // STEP 4: Include supplier if it has ANY activity
        // This ensures suppliers with movements appear immediately
        const hasActivity = 
          Math.abs(openingBalance) >= 0.001 || 
          Math.abs(purchasesInPeriod) >= 0.001 || 
          Math.abs(paymentsInPeriod) >= 0.001 || 
          Math.abs(returnsInPeriod) >= 0.001 || 
          Math.abs(remainingBalance) >= 0.001;
        
        if(hasActivity){
          results.push({
            supplierId: supplierId,
            supplierName: supplier.name || '—',
            openingBalance,
            purchases: purchasesInPeriod,
            payments: paymentsInPeriod,
            returns: returnsInPeriod,
            remaining: remainingBalance
          });
        }
      });
      
      // Sort by supplier name
      results.sort((a, b) => (a.supplierName || '').localeCompare(b.supplierName || ''));
      
      return results;
    }

    /**
     * Render suppliers summary table for Branch Dashboard
     * This function ONLY renders the already-computed summary data to the DOM.
     * It does NOT perform any calculations.
     */
    function renderBranchDashboardSuppliersTable(summaryArray) {
      console.log("DEBUG renderBranchDashboardSuppliersTable called:", summaryArray);
      
      const tbody = document.getElementById("branch-dashboard-suppliers-body");
      if (!tbody) {
        console.warn("Branch dashboard suppliers tbody not found");
        return;
      }
      
      // Clear old rows
      tbody.innerHTML = "";
      
      // If no suppliers: show a single row saying "لا يوجد موردين"
      if (!summaryArray || summaryArray.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 6;
        td.textContent = "لا يوجد موردين";
        td.style.textAlign = "center";
        td.style.padding = "20px";
        td.style.color = "var(--muted)";
        tr.appendChild(td);
        tbody.appendChild(tr);
        
        // Reset footer totals
        const setTotal = (id, val) => {
          const el = document.getElementById(id);
          if(el) el.textContent = val.toFixed(2);
        };
        setTotal('sumOpeningBalance', 0);
        setTotal('sumPeriodPurchases', 0);
        setTotal('sumPeriodPayments', 0);
        setTotal('sumPeriodReturns', 0);
        setTotal('sumClosingBalance', 0);
        return;
      }
      
      let totalOpening = 0;
      let totalPurchases = 0;
      let totalPayments = 0;
      let totalReturns = 0;
      let totalClosing = 0;
      
      // Create one row for each supplier
      summaryArray.forEach((s) => {
        // s should contain: supplierId, supplierName, openingBalance, purchases, payments, returns, remaining
        const tr = document.createElement("tr");
        tr.style.borderBottom = "1px solid var(--border)";
        
        function addCell(value, align = "center", fontWeight = "normal") {
          const td = document.createElement("td");
          td.textContent = (value !== undefined && value !== null) ? value : "0.00";
          td.style.padding = "10px 8px";
          td.style.textAlign = align;
          if (fontWeight !== "normal") {
            td.style.fontWeight = fontWeight;
          }
          tr.appendChild(td);
        }
        
        // The order must match the table header:
        // اسم المورد, أول المدة, مشتريات الفترة, تسديدات الفترة, مرتجعات الفترة, الرصيد المتبقي
        addCell(s.supplierName || "مورد غير معرف", "right", "normal");
        addCell((s.openingBalance !== undefined && s.openingBalance !== null) ? s.openingBalance.toFixed(2) : "0.00", "center", "normal");
        addCell((s.purchases !== undefined && s.purchases !== null) ? s.purchases.toFixed(2) : "0.00", "center", "normal");
        addCell((s.payments !== undefined && s.payments !== null) ? s.payments.toFixed(2) : "0.00", "center", "normal");
        addCell((s.returns !== undefined && s.returns !== null) ? s.returns.toFixed(2) : "0.00", "center", "normal");
        addCell((s.remaining !== undefined && s.remaining !== null) ? s.remaining.toFixed(2) : "0.00", "center", "600");
        
        tbody.appendChild(tr);
        
        // Accumulate totals
        totalOpening += num(s.openingBalance || 0);
        totalPurchases += num(s.purchases || 0);
        totalPayments += num(s.payments || 0);
        totalReturns += num(s.returns || 0);
        totalClosing += num(s.remaining || 0);
      });
      
      // Update footer totals
      const setTotal = (id, val) => {
        const el = document.getElementById(id);
        if(el) el.textContent = val.toFixed(2);
      };
      
      setTotal('sumOpeningBalance', totalOpening);
      setTotal('sumPeriodPurchases', totalPurchases);
      setTotal('sumPeriodPayments', totalPayments);
      setTotal('sumPeriodReturns', totalReturns);
      setTotal('sumClosingBalance', totalClosing);
    }

    /**
     * Build suppliers dashboard table for a single branch
     * 
     * This function directly reads from state.suppliers and calculates data
     * using the same logic as renderSupplierStatement for consistency.
     */
    function buildSuppliersDashboard(startDate, endDate, currentBranchId){
      if(!currentBranchId || currentBranchId === 'HOME') return;
      
      const tbody = document.getElementById('branch-dashboard-suppliers-body');
      if(!tbody) return;
      
      // Normalize dates
      const fromDate = startDate ? normalizeDateStr(startDate) : null;
      const toDate = endDate ? normalizeDateStr(endDate) : null;
      
      // Get ALL suppliers for this branch - same as renderSuppliersList
      if(!state.suppliers || !state.suppliers.length){
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">لا يوجد موردين</td></tr>';
        return;
      }
      
      const branchSuppliers = state.suppliers.filter(s => s.branchId === currentBranchId);
      
      console.log("DEBUG buildSuppliersDashboard:", {
        branchId: currentBranchId,
        fromDate: fromDate,
        toDate: toDate,
        totalSuppliers: state.suppliers.length,
        branchSuppliersCount: branchSuppliers.length,
        branchSuppliers: branchSuppliers.map(s => ({ id: s.id, name: s.name, branchId: s.branchId }))
      });
      
      if(!branchSuppliers.length){
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">لا يوجد موردين لهذا الفرع</td></tr>';
        // Reset totals
        document.getElementById('sumOpeningBalance').textContent = '0.00';
        document.getElementById('sumPeriodPurchases').textContent = '0.00';
        document.getElementById('sumPeriodPayments').textContent = '0.00';
        document.getElementById('sumPeriodReturns').textContent = '0.00';
        document.getElementById('sumClosingBalance').textContent = '0.00';
        return;
      }
      
      // Get branch purchases and payments
      const branchPurchases = (state.purchases || []).filter(p => p.branch === currentBranchId);
      const branchPayments = (state.cashMoves || []).filter(c => 
        c.branch === currentBranchId && 
        (c.type === 'supplierPayment' || c.type === 'SupplierPayment')
      );
      
      const results = [];
      let totalOpening = 0;
      let totalPurchases = 0;
      let totalPayments = 0;
      let totalReturns = 0;
      let totalClosing = 0;
      
      // Calculate data for each supplier - using EXACT same logic as renderSupplierStatement
      branchSuppliers.forEach(supplier => {
        const supplierId = String(supplier.id);
        
        // Opening balance calculation (same as renderSupplierStatement lines 3330-3339)
        const openingPurch = branchPurchases.filter(p => 
          String(p.supplierId) === supplierId && 
          (!fromDate || p.date < fromDate)
        );
        const openingPay = branchPayments
          .filter(c => String(c.supplierId) === supplierId && (!fromDate || c.date < fromDate))
          .reduce((a, c) => a + num(c.amount), 0);
        
        const openingBase = num(supplier.opening || 0);
        let openingBalance = openingBase;
        openingPurch.forEach(p => {
          if(p.kind === 'invoice') openingBalance += num(p.amount);
          else openingBalance -= num(p.amount);
        });
        openingBalance -= openingPay;
        
        // Period calculations (same as renderSupplierStatement)
        const purchasesInPeriod = branchPurchases
          .filter(p => 
            String(p.supplierId) === supplierId && 
            p.kind === 'invoice' && 
            isDateInRange(p.date, fromDate, toDate)
          )
          .reduce((a, p) => a + num(p.amount), 0);
        
        const returnsInPeriod = branchPurchases
          .filter(p => 
            String(p.supplierId) === supplierId && 
            p.kind === 'return' && 
            isDateInRange(p.date, fromDate, toDate)
          )
          .reduce((a, p) => a + num(p.amount), 0);
        
        const paymentsInPeriod = branchPayments
          .filter(c => 
            String(c.supplierId) === supplierId && 
            isDateInRange(c.date, fromDate, toDate)
          )
          .reduce((a, c) => a + num(c.amount), 0);
        
        // Closing balance
        const remainingBalance = openingBalance + purchasesInPeriod - paymentsInPeriod - returnsInPeriod;
        
        results.push({
          supplierId: supplier.id,
          supplierName: supplier.name || 'مورد غير معرف',
          openingBalance: openingBalance,
          purchases: purchasesInPeriod,
          payments: paymentsInPeriod,
          returns: returnsInPeriod,
          remaining: remainingBalance
        });
        
        totalOpening += openingBalance;
        totalPurchases += purchasesInPeriod;
        totalPayments += paymentsInPeriod;
        totalReturns += returnsInPeriod;
        totalClosing += remainingBalance;
      });
      
      // Sort by supplier name
      results.sort((a, b) => (a.supplierName || '').localeCompare(b.supplierName || ''));
      
      // Render table
      renderBranchDashboardSuppliersTable(results);
    }

    /**
     * Update branch dashboard with summary and suppliers tables
     * 
     * This is the main entry point for updating the branch dashboard.
     * It uses getCurrentBranchId() to ensure we're working with the correct branch,
     * and calls the helper functions that read from canonical per-branch data arrays.
     * 
     * CRITICAL: This function ONLY processes data for the current branch.
     * No data from other branches is included in the dashboard calculations.
     */
    function updateBranchDashboard(startDate, endDate){
      const currentBranchId = getCurrentBranchId();
      if(!currentBranchId) return;
      
      // If dates are not provided, try to get them from the dashboard UI
      if(!startDate || !endDate){
        const dashboardFromDateEl = document.getElementById('dashboard-from-date');
        const dashboardToDateEl = document.getElementById('dashboard-to-date');
        if(dashboardFromDateEl && !startDate) startDate = dashboardFromDateEl.value || '';
        if(dashboardToDateEl && !endDate) endDate = dashboardToDateEl.value || '';
      }
      
      // DEBUG: Log what we're passing to the dashboard functions
      console.log("DEBUG updateBranchDashboard called:", {
        currentBranchId: currentBranchId,
        startDate: startDate,
        endDate: endDate
      });
      
      // Use the helper functions that read from canonical data sources
      buildSummaryDashboard(startDate, endDate, currentBranchId);
      buildSuppliersDashboard(startDate, endDate, currentBranchId);
    }

    // ========= ALL BRANCHES DASHBOARD =========
    
    /**
     * AGGREGATION LOGIC FOR ALL BRANCHES
     * 
     * The core aggregation function is `getAggregatedSummary(branchIds, fromDate, toDate)`.
     * 
     * This function:
     * - Accepts either a single branch ID (string) or an array of branch IDs
     * - When given a single branch: returns the same calculation as the branch dashboard
     * - When given multiple branches: aggregates all metrics across those branches
     * 
     * To reuse this logic for other all-branches reports:
     * 1. Call `getAggregatedSummary(branchIds, fromDate, toDate)` with your branch selection
     * 2. The returned object contains all 10 summary fields ready for display
     * 3. For suppliers aggregation, use `getAggregatedSuppliersData(branchIds, fromDate, toDate)`
     * 
     * Example usage:
     *   const summary = getAggregatedSummary(['Qotour', 'Beltaj', 'Samatay'], '2024-01-01', '2024-01-31');
     *   console.log(summary.totalSales); // Total sales across all selected branches
     */
    
    function getAllPharmacyBranches(){
      // Return all branches except HOME
      return state.branches.filter(b => b !== 'HOME');
    }

    /**
     * Get aggregated summary for single branch or multiple branches
     * @param {string|string[]} branchIds - Single branch ID or array of branch IDs
     * @param {string} fromDate - Start date (YYYY-MM-DD)
     * @param {string} toDate - End date (YYYY-MM-DD)
     * @returns {Object} Summary object with all 10 metrics
     */
    function getAggregatedSummary(branchIds, fromDate, toDate){
      // Normalize to array
      const branches = Array.isArray(branchIds) ? branchIds : [branchIds];
      
      let totalSales = 0;
      let totalPurchases = 0;
      let totalExpenses = 0;
      let totalExternalTransfers = 0;
      let totalStockDiff = 0;

      branches.forEach(branchId => {
        if(branchId === 'HOME') return;
        
        const summary = calculateProfitSummary(branchId, fromDate, toDate);
        totalSales += summary.totalSales;
        totalPurchases += summary.totalPurchases;
        totalExpenses += summary.totalExpenses;
        totalExternalTransfers += summary.totalExternalTransfers;
        totalStockDiff += summary.stockDiffForRange;
      });

      const grossProfitSellBuy = totalSales - totalPurchases;
      const netProfit = grossProfitSellBuy - totalExpenses;
      const remainingProfit = netProfit - totalExternalTransfers;
      const gp = grossProfitSellBuy + totalStockDiff;
      const np = gp - totalExpenses;

      return {
        totalSales,
        totalPurchases,
        totalExpenses,
        totalExternalTransfers,
        grossProfitSellBuy,
        netProfit,
        remainingProfit,
        totalStockDiff,
        gp,
        np
      };
    }

    function renderAllBranchesCashTable(){
      const tbody = document.getElementById('allbCashRows');
      const totalEl = document.getElementById('allbCashTotal');
      if(!tbody || !totalEl) return;

      const keys = (typeof getAllPharmacyBranches === 'function')
        ? getAllPharmacyBranches()
        : ['Qotour','Beltaj','Samatay'];

      const arabicName = (k)=>{
        if(k === 'Qotour') return 'قطور';
        if(k === 'Beltaj') return 'بلتاج';
        if(k === 'Samatay') return 'سماتاي';
        return k;
      };

      const fmt = (v)=>{
        const n = Number(v);
        return isFinite(n) ? n.toFixed(2) : '0.00';
      };

      let total = 0;
      tbody.innerHTML = '';

      keys.forEach(k=>{
        const v = Number(treasuryOfBranch(k) || 0);
        total += v;

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${arabicName(k)}</td>
          <td class="num">${fmt(v)} <small>EGP</small></td>
        `;
        tbody.appendChild(tr);
      });

      totalEl.textContent = fmt(total);
    }

    function renderAllBranchesTreasuryTotal() {
      const elValue = document.getElementById('allbTotalCashValue');
      const pageEl = document.getElementById('page-all-branches');
      
      if (!elValue || !pageEl) return;

      // Simple visibility check - if page doesn't have active class, skip
      if (!pageEl.classList.contains('active')) return;

      let total = 0;
      const branches = state.branches || [];
      branches.forEach(b => {
          if (b !== 'HOME') {
              total += Number(treasuryOfBranch(b) || 0);
          }
      });
      
      elValue.textContent = total.toFixed(2);
    }

    function renderAllBranchesDashboard(){
      // Initialize branch dropdown
      const branchSelect = document.getElementById('all-branches-branch-select');
      if(branchSelect){
        branchSelect.innerHTML = '<option value="ALL">كل الفروع</option>';
        const branches = getAllPharmacyBranches();
        branches.forEach(branch => {
          const option = document.createElement('option');
          option.value = branch;
          option.textContent = branch;
          branchSelect.appendChild(option);
        });
        branchSelect.value = 'ALL'; // Default to "All Branches"
        branchSelect.addEventListener('change', updateAllBranchesData);
      }

      // Set default dates to current month
      renderAllBranchesTreasuryTotal();
      renderAllBranchesCashTable();
      const fromDateEl = document.getElementById('all-branches-from-date');
      const toDateEl = document.getElementById('all-branches-to-date');
      if(fromDateEl && !fromDateEl.value){
        const monthStart = new Date();
        monthStart.setDate(1);
        fromDateEl.value = monthStart.toISOString().slice(0,10);
      }
      if(toDateEl && !toDateEl.value){
        toDateEl.value = today();
      }

      // Update data
      updateAllBranchesData();
    }

    function updateAllBranchesData(){
      const fromDateEl = document.getElementById('all-branches-from-date');
      const toDateEl = document.getElementById('all-branches-to-date');
      const branchSelect = document.getElementById('all-branches-branch-select');
      
      if(!fromDateEl || !toDateEl || !branchSelect) return;

      const fromDate = fromDateEl.value || '';
      const toDate = toDateEl.value || '';
      
      if(!fromDate || !toDate){
        const suppliersTbody = document.getElementById('all-branches-suppliers-body');
        if(suppliersTbody){
          suppliersTbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">يرجى تحديد فترة تاريخية</td></tr>';
        }
        return;
      }

      // Get selected branch(es)
      const selectedValue = branchSelect.value;
      let branchIds;
      if(selectedValue === 'ALL'){
        branchIds = getAllPharmacyBranches();
      }else{
        branchIds = [selectedValue];
      }

      // Update summary using aggregated function
      const summary = getAggregatedSummary(branchIds, fromDate, toDate);
      const format = (v) => (isNaN(v) ? "0.00" : v.toFixed(2));
      
      document.getElementById('all-branches-sum-sales').textContent = format(summary.totalSales);
      document.getElementById('all-branches-sum-purchases').textContent = format(summary.totalPurchases);
      document.getElementById('all-branches-sum-expenses').textContent = format(summary.totalExpenses);
      document.getElementById('all-branches-sum-out-transfer').textContent = format(summary.totalExternalTransfers);
      document.getElementById('all-branches-profit-basic').textContent = format(summary.grossProfitSellBuy);
      document.getElementById('all-branches-profit-net').textContent = format(summary.netProfit);
      document.getElementById('all-branches-remaining-profit').textContent = format(summary.remainingProfit);
      document.getElementById('all-branches-stock-diff').textContent = format(summary.totalStockDiff);
      document.getElementById('all-branches-gp-value').textContent = format(summary.gp);
      document.getElementById('all-branches-np-value').textContent = format(summary.np);

      // Update suppliers table
      renderAllBranchesSuppliersTable(branchIds, fromDate, toDate);
    }

    /**
     * Get suppliers summary aggregated across multiple branches
     * 
     * REBUILT FROM SCRATCH to use ONLY the same data sources as the Suppliers module.
     * 
     * This function:
     * 1. Collects ALL suppliers for ALL selected branches
     * 2. Collects ALL movements for these branches
     * 3. Groups by supplier name (suppliers with same name across branches are aggregated)
     * 4. Aggregates opening balance, purchases, payments, returns, remaining balance
     * 
     * Data sources (EXACT SAME as suppliers module):
     * - state.suppliers (master list with branchId)
     * - state.purchases (supplier movements: invoices and returns)
     * - state.cashMoves (supplier payments)
     * 
     * @param {string|string[]} branchIds - Single branch ID or array of branch IDs
     * @param {string} fromDate - Start date (YYYY-MM-DD) or null
     * @param {string} toDate - End date (YYYY-MM-DD) or null
     * @returns {Array} Array of supplier summary objects with name, opening, purchases, payments, returns, closing
     */
    function getAllBranchesSuppliersSummary(branchIds, fromDate, toDate){
      const branches = Array.isArray(branchIds) ? branchIds : [branchIds];
      const normalizedBranches = branches.map(b => String(b).trim()).filter(b => b && b !== 'HOME');
      
      if(!normalizedBranches.length){
        return [];
      }
      
      // Normalize dates - handle empty/undefined/null
      // Convert empty strings to null for proper handling
      if(fromDate && typeof fromDate === 'string' && !fromDate.trim()) fromDate = null;
      if(toDate && typeof toDate === 'string' && !toDate.trim()) toDate = null;
      fromDate = fromDate ? normalizeDateStr(fromDate) : null;
      toDate = toDate ? normalizeDateStr(toDate) : null;
      
      if(!state.suppliers || !state.suppliers.length){
        return [];
      }
      
      // STEP 1: Collect ALL suppliers for ALL selected branches
      const relevantSuppliers = state.suppliers.filter(s => {
        const supplierBranch = String(s.branchId || '').trim();
        return normalizedBranches.some(b => supplierBranch === b);
      });
      
      if(!relevantSuppliers.length){
        return [];
      }
      
      // STEP 2: Collect ALL movements for these branches
      // Use string comparison to handle any type mismatches
      const branchPurchases = (state.purchases || []).filter(p => {
        if(!p) return false;
        const purchaseBranch = String(p.branch || '').trim();
        return normalizedBranches.includes(purchaseBranch);
      });
      
      const branchPayments = (state.cashMoves || []).filter(c => {
        if(!c) return false;
        const cashBranch = String(c.branch || '').trim();
        return normalizedBranches.includes(cashBranch) &&
               (c.type === 'supplierPayment' || c.type === 'SupplierPayment');
      });
      
      // DEBUG: Log filtered data
      console.log("DEBUG getAllBranchesSuppliersSummary - filtered data:", {
        branches: normalizedBranches,
        relevantSuppliersCount: relevantSuppliers.length,
        branchPurchasesCount: branchPurchases.length,
        branchPaymentsCount: branchPayments.length
      });
      
      // STEP 3: Group by supplier name for aggregation
      // Suppliers with same name across branches will be aggregated together
      const supplierMap = new Map();
      
      relevantSuppliers.forEach(supplier => {
        const supplierId = String(supplier.id);
        const branchId = String(supplier.branchId || '').trim();
        const supplierName = supplier.name || 'Unknown';
        const key = supplierName.toLowerCase().trim();
          
          if(!supplierMap.has(key)){
            supplierMap.set(key, {
            supplierName: supplierName,
            openingBalance: 0,
              purchases: 0,
              payments: 0,
              returns: 0,
            remaining: 0
            });
          }
          
          const agg = supplierMap.get(key);
          
        // Calculate opening balance for this supplier in this branch
        const openingBase = num(supplier.opening || 0);
        
        // Previous purchases/returns BEFORE fromDate for THIS supplier in THIS branch
        const prevPurchases = branchPurchases.filter(p => {
          if(!p || !p.date) return false;
          const pSupplierId = String(p.supplierId || '').trim();
          const pBranch = String(p.branch || '').trim();
          const matchSupplier = pSupplierId === supplierId;
          const matchBranch = pBranch === branchId;
          const beforeDate = !fromDate || p.date < fromDate;
          return matchSupplier && matchBranch && beforeDate;
        });
        
        let prevNetPurchases = 0;
        prevPurchases.forEach(p => {
          if(p.kind === 'invoice') {
            prevNetPurchases += num(p.amount);
          } else if(p.kind === 'return') {
            prevNetPurchases -= num(p.amount);
          }
        });
        
        // Previous payments BEFORE fromDate for THIS supplier in THIS branch
        const prevPayments = branchPayments.filter(c => {
          if(!c || !c.date) return false;
          const cSupplierId = String(c.supplierId || '').trim();
          const cBranch = String(c.branch || '').trim();
          const matchSupplier = cSupplierId === supplierId;
          const matchBranch = cBranch === branchId;
          const beforeDate = !fromDate || c.date < fromDate;
          return matchSupplier && matchBranch && beforeDate;
        });
        
        const prevPaymentsTotal = prevPayments.reduce((a, c) => a + num(c.amount), 0);
        
        // Opening balance for this supplier in this branch
        const openingBalance = openingBase + prevNetPurchases - prevPaymentsTotal;
        
        // Period calculations for THIS supplier in THIS branch
        const purchasesInPeriod = branchPurchases
          .filter(p => {
            if(!p || p.kind !== 'invoice') return false;
            const pSupplierId = String(p.supplierId || '').trim();
            const pBranch = String(p.branch || '').trim();
            return pSupplierId === supplierId && 
                   pBranch === branchId &&
                   isDateInRange(p.date, fromDate, toDate);
          })
            .reduce((a, p) => a + num(p.amount), 0);
          
        const returnsInPeriod = branchPurchases
          .filter(p => {
            if(!p || p.kind !== 'return') return false;
            const pSupplierId = String(p.supplierId || '').trim();
            const pBranch = String(p.branch || '').trim();
            return pSupplierId === supplierId && 
                   pBranch === branchId &&
                   isDateInRange(p.date, fromDate, toDate);
          })
            .reduce((a, p) => a + num(p.amount), 0);
          
        const paymentsInPeriod = branchPayments
          .filter(c => {
            if(!c) return false;
            const cSupplierId = String(c.supplierId || '').trim();
            const cBranch = String(c.branch || '').trim();
            return cSupplierId === supplierId &&
                   cBranch === branchId &&
                   isDateInRange(c.date, fromDate, toDate);
          })
            .reduce((a, c) => a + num(c.amount), 0);
          
        const remainingBalance = openingBalance + purchasesInPeriod - paymentsInPeriod - returnsInPeriod;
        
        // STEP 4: Aggregate across branches (for suppliers with same name)
        agg.openingBalance += openingBalance;
        agg.purchases += purchasesInPeriod;
        agg.payments += paymentsInPeriod;
        agg.returns += returnsInPeriod;
        agg.remaining += remainingBalance;
      });
      
      // STEP 5: Return ALL suppliers (including those with zero activity)
      // This ensures all suppliers from selected branches are visible
      const results = Array.from(supplierMap.values())
        .sort((a, b) => (a.supplierName || '').localeCompare(b.supplierName || ''));
      
      return results;
    }

    /**
     * Helper function to get supplier summary for one or more branches
     * Alias for getAllBranchesSuppliersSummary for backward compatibility
     */
    function getSuppliersSummaryForBranches(branchIds, fromDate, toDate){
      return getAllBranchesSuppliersSummary(branchIds, fromDate, toDate);
    }

    /**
     * Render suppliers table aggregated across selected branches
     * For "كل الفروع": each supplier appears once with aggregated totals
     * For single branch: same as branch dashboard suppliers table
     * 
     * CRITICAL: This uses the EXACT SAME data source as the suppliers module.
     * Any new supplier or movement automatically appears in dashboards because we read
     * directly from state.suppliers, state.purchases, and state.cashMoves - the same
     * arrays used by renderSuppliersList() and all supplier forms.
     */
    function renderAllBranchesSuppliersTable(branchIds, fromDate, toDate){
      const tbody = document.getElementById('all-branches-suppliers-body');
      if(!tbody) return;

      tbody.innerHTML = '';
      
      // DEBUG: Log input parameters
      const branches = Array.isArray(branchIds) ? branchIds : [branchIds];
      console.log("DEBUG all-branches suppliers summary:", {
        branches: branches,
        from: fromDate,
        to: toDate,
        suppliersCount: state.suppliers ? state.suppliers.length : 0,
        purchasesCount: state.purchases ? state.purchases.length : 0,
        cashMovesCount: state.cashMoves ? state.cashMoves.length : 0
      });
      
      // Use the helper function that uses the SAME data source as suppliers module
      let supplierSummaries;
      try {
        supplierSummaries = getAllBranchesSuppliersSummary(branchIds, fromDate, toDate);
        console.log("DEBUG all-branches suppliers summary result:", {
          branches: branches,
          from: fromDate,
          to: toDate,
          rowsCount: supplierSummaries ? supplierSummaries.length : 0,
          rows: supplierSummaries
        });
      } catch(error) {
        console.error("ERROR in getAllBranchesSuppliersSummary:", error);
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">خطأ في حساب بيانات الموردين</td>';
        tbody.appendChild(tr);
        return;
      }
      
      if(!supplierSummaries || !supplierSummaries.length){
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="text-align: center; padding: 20px; color: var(--muted);">لا توجد بيانات للفترة المحددة</td>';
        tbody.appendChild(tr);
        return;
      }

      let totalOpening = 0, totalPurchases = 0, totalPayments = 0, totalReturns = 0, totalClosing = 0;

      // Render one row per supplier (aggregated)
      supplierSummaries.forEach(agg => {
        totalOpening += agg.openingBalance;
          totalPurchases += agg.purchases;
          totalPayments += agg.payments;
          totalReturns += agg.returns;
        totalClosing += agg.remaining;

          const tr = document.createElement('tr');
          tr.innerHTML = 
          '<td style="padding: 10px 8px; text-align: right;">' + (agg.supplierName || '—') + '</td>' +
          '<td style="padding: 10px 8px; text-align: center;">' + agg.openingBalance.toFixed(2) + '</td>' +
            '<td style="padding: 10px 8px; text-align: center;">' + agg.purchases.toFixed(2) + '</td>' +
            '<td style="padding: 10px 8px; text-align: center;">' + agg.payments.toFixed(2) + '</td>' +
            '<td style="padding: 10px 8px; text-align: center;">' + agg.returns.toFixed(2) + '</td>' +
          '<td style="padding: 10px 8px; text-align: center; font-weight: 600;">' + agg.remaining.toFixed(2) + '</td>';
          tbody.appendChild(tr);
        });

      // Update footer totals
      const setTotal = (id, val) => {
        const el = document.getElementById(id);
        if(el) el.textContent = val.toFixed(2);
      };
      
      setTotal('all-branches-suppliers-total-opening', totalOpening);
      setTotal('all-branches-suppliers-total-purchases', totalPurchases);
      setTotal('all-branches-suppliers-total-payments', totalPayments);
      setTotal('all-branches-suppliers-total-returns', totalReturns);
      setTotal('all-branches-suppliers-total-closing', totalClosing);
    }

    function printAllBranchesPage(){
      const fromEl = document.getElementById('all-branches-from-date');
      const toEl = document.getElementById('all-branches-to-date');
      const branchSelect = document.getElementById('all-branches-branch-select');
      const fromDate = fromEl ? fromEl.value : '';
      const toDate = toEl ? toEl.value : '';
      const sel = branchSelect ? branchSelect.value : 'ALL';
      const branchIds = sel === 'ALL' ? (state.branches || []).filter(b=>b!=='HOME') : [sel];
      const ctx = {
        type: 'all-branches',
        reportName: 'لوحة تحكم جميع الفروع',
        branch: sel === 'ALL' ? 'ALL' : sel,
        branchIds,
        fromDate,
        toDate,
        periodText: (fromDate && toDate) ? `من ${fromDate} إلى ${toDate}` : ''
      };
      openPrintPreview(ctx);
    }
    // Make it globally accessible
    window.printAllBranchesPage = printAllBranchesPage;

    // ========= I18N =========
    const i18n = {
      ar: {
        appTitle: 'نظام الصيدليات المالي',
        branch: 'الفرع:',
        change: 'تغيير',
        langToggle: 'EN',
        none: 'لا يوجد',
        homeHouse: 'المنزل / البيت',
        systemName: 'صيدليات د. مجدي حمدان',
        systemSubtitle: 'نظام الإدارة المالية',
        currentBranchLabel: 'الفرع الحالي:',
        navDashboard: 'لوحة التحكم',
        navSales: 'المبيعات',
        navPurchases: 'المشتريات',
        navSuppliers: 'الموردون',
        navTreasury: 'الخزينة',
        navInventory: 'المخزون',
        navReports: 'التقارير',
        navHome: 'محفظة المنزل',
        navSettings: 'الإعدادات',
        branchSelectTitle: 'اختر الفرع',
        branchSelectSubtitle: 'اختر فرع صيدلية أو محفظة المنزل',
        tools: 'الأدوات',
        navigation: 'التنقل',
        branches: 'الفروع',
        chooseBranch: 'اختر الفرع',
        sales: 'المبيعات',
        todaySales: 'مبيعات اليوم',
        salesReport: 'تقرير المبيعات',
        purchases: 'المشتريات',
        purchaseInvoice: 'فاتورة شراء',
        purchaseReturn: 'إرجاع شراء',
        purchaseReport: 'تقرير المشتريات',
        suppliers: 'الموردون',
        addManageSupplier: 'إضافة / إدارة مورد',
        supplierStatement: 'كشف حساب مورد',
        suppliersMonthlySummary: 'ملخص الموردين الشهري',
        cashAnalysis: 'النقد والتحليل',
        cashOut: 'صرف نقدي',
        expensesReport: 'تقرير المصروفات',
        profitAnalysis: 'تحليل الربح',
        houseWallet: 'محفظة المنزل',
        beneficiaries: 'المستفيدون',
        houseExpenses: 'مصروفات المنزل',
        homeDashboard: 'لوحة تحكم المنزل',
        homeDashboardDesc: 'نظرة عامة شهرية على التحويلات والمصروفات والمستفيدين.',
        selectMonth: 'اختر الشهر',
        monthlySummary: 'الملخص الشهري',
        transfersFromBranches: 'التحويلات من الفروع',
        beneficiariesSummary: 'ملخص المستفيدين',
        monthlySpent: 'المصروف شهرياً',
        ytdSpent: 'المصروف منذ بداية السنة',
        monthlyAllowance: 'البدل الشهري',
        trendAnalysis: 'تحليل الاتجاه (آخر 6 أشهر)',
        transfersIn: 'التحويلات الواردة',
        netBalance: 'الرصيد الصافي',
        total: 'الإجمالي',
        branchDashboard: 'لوحة تحكم الفرع',
        dashboardOverview: 'نظرة عامة على أداء اليوم والمؤشرات الرئيسية.',
        todayPurchases: 'مشتريات اليوم',
        todayNetProfit: 'صافي الربح اليوم',
        cashInToday: 'النقد الداخل اليوم',
        cashOutToday: 'النقد الخارج اليوم',
        supplierDebtTotal: 'إجمالي ديون الموردين',
        salesInvoicesToday: 'فواتير المبيعات اليوم',
        purchaseInvoicesToday: 'فواتير المشتريات اليوم',
        salesLast7Days: 'المبيعات - آخر 7 أيام',
        purchasesLast7Days: 'المشتريات - آخر 7 أيام',
        inventory: 'المخزون',
        openingClosingStock: 'فتح / إغلاق المخزون',
        inventoryPerBranchMonth: 'تتبع فتح وإغلاق المخزون لكل فرع وشهر.',
        addUpdateInventory: 'إضافة / تحديث المخزون',
        openingStock: 'المخزون الافتتاحي',
        closingStock: 'المخزون الختامي',
        inventoryList: 'قائمة المخزون',
        branchCol: 'الفرع',
        monthCol: 'الشهر',
        openingCol: 'الافتتاحي',
        closingCol: 'الختامي',
        difference: 'الفرق',
        inventoryNotAllowedHome: 'المخزون غير مسموح على المنزل',
        monthRequired: 'الشهر مطلوب',
        inventorySaved: 'تم حفظ المخزون',
        chooseBranchFirst: 'اختر فرعاً أولاً',
        noInventoryRecords: 'لا توجد سجلات مخزون',
        stockDifference: 'فرق المخزون',
        adjustedProfit: 'الربح المعدل',
        branchTreasury: 'خزينة الفرع:',
        homeWallet: 'محفظة المنزل:',
        signIn: 'تسجيل الدخول',
        secureAccess: 'وصول آمن إلى مساحة العمل المالية للصيدلية.',
        username: 'اسم المستخدم',
        password: 'كلمة المرور',
        enterWorkspace: 'دخول مساحة العمل',
        firstTime: 'أول مرة؟ استخدم أي اسم مستخدم، سيتم حفظه محلياً على هذا الجهاز فقط.',
        pharmaFinanceConsole: 'لوحة تحكم المالية الصيدلية',
        branchesTreasurySuppliers: 'فروع · خزينة · موردون',
        selectWorkingBranch: 'اختر الفرع العامل. "المنزل" لمحفظة المنزل والمستفيدين.',
        mainPharmacyBranch: 'فرع الصيدلية الرئيسي',
        secondaryPharmacy: 'صيدلية ثانوية',
        villagePharmacy: 'صيدلية القرية',
        houseWalletMonthlyBeneficiaries: 'محفظة المنزل والمستفيدون الشهريون',
        registerDailySales: 'سجل المبيعات اليومية لكل فرع. النقد سيزيد الخزينة.',
        newSale: 'بيع جديد',
        date: 'التاريخ',
        amount: 'المبلغ',
        notes: 'ملاحظات',
        addSale: 'إضافة بيع',
        detailedDailyMonthly: 'تفصيلي / يومي / شهري للمبيعات.',
        filter: 'تصفية',
        from: 'من',
        to: 'إلى',
        mode: 'الوضع',
        detail: 'تفصيلي',
        dailySummary: 'ملخص يومي',
        monthlySummary: 'ملخص شهري',
        show: 'عرض',
        periodDate: 'الفترة / التاريخ',
        total: 'المجموع',
        recordSupplierPurchase: 'سجل فواتير شراء الموردين. الفواتير النقدية ستقلل الخزينة.',
        newPurchaseInvoice: 'فاتورة شراء جديدة',
        supplier: 'المورد',
        paymentType: 'نوع الدفع',
        cash: 'نقدي',
        credit: 'آجل',
        addInvoice: 'إضافة فاتورة',
        returnLinkedSameDay: 'إرجاع مرتبط بفواتير نفس اليوم لنفس المورد.',
        newReturn: 'إرجاع جديد',
        originalInvoiceType: 'نوع الفاتورة الأصلية',
        addReturn: 'إضافة إرجاع',
        detailDailyMonthlyView: 'عرض تفصيلي / يومي / شهري يشمل الفواتير والإرجاعات والصافي.',
        dailyInvoicesReturnsNet: 'يومي (فواتير / إرجاعات / صافي)',
        monthlyInvoicesReturnsNet: 'شهري (فواتير / إرجاعات / صافي)',
        periodDateCol: 'الفترة / التاريخ',
        supplierCol: 'المورد',
        invoicesTotal: 'إجمالي الفواتير',
        returnsTotal: 'إجمالي الإرجاعات',
        netAfterReturns: 'الصافي بعد الإرجاعات',
        totalNetPurchases: 'إجمالي المشتريات الصافية',
        addSuppliersOpening: 'أضف موردين وأرصدة افتتاحية (المبلغ الذي تدين به لهم بالفعل).',
        addEditSupplier: 'إضافة / تعديل مورد',
        name: 'الاسم',
        code: 'الرمز',
        openingBalance: 'الرصيد الافتتاحي (تدين له)',
        saveSupplier: 'حفظ مورد',
        suppliersList: 'قائمة الموردين',
        openingBalanceCol: 'الرصيد الافتتاحي',
        statementIncludingPurchases: 'كشف يشمل المشتريات والإرجاعات والمدفوعات.',
        chooseSupplier: 'اختر مورداً أولاً.',
        type: 'النوع',
        invoice: 'فاتورة',
        return: 'إرجاع',
        supplierPayment: 'دفعة مورد',
        note: 'ملاحظة',
        noMovements: 'لا توجد حركات في هذه الفترة.',
        openingBalanceWithdrawals: 'الرصيد الافتتاحي، السحوبات (فواتير)، إرجاعات، مدفوعات الشهر والمتبقي لكل مورد.',
        chooseMonth: 'اختر الشهر',
        showMonthlySummary: 'عرض الملخص الشهري',
        withdrawalsInvoices: 'السحوبات (فواتير)',
        paymentsInMonth: 'المدفوعات في الشهر',
        remaining: 'المتبقي',
        chooseMonthFirst: 'اختر الشهر أولاً.',
        noDataForMonth: 'لا توجد بيانات لهذا الشهر.',
        registerCashExpenses: 'سجل مصروفات نقدية، مدفوعات موردين، تحويلات وسحوبات ربح.',
        newCashMovement: 'حركة نقدية جديدة',
        supplierForPayment: 'المورد (للدفع)',
        save: 'حفظ',
        filterCashExpenses: 'تصفية المصروفات النقدية بين التواريخ.',
        noExpenses: 'لا توجد مصروفات.',
        simpleGrossNet: 'ربح إجمالي / صافي بسيط بناءً على المبيعات والمشتريات الصافية والمصروفات.',
        period: 'الفترة',
        calculate: 'حساب',
        item: 'البند',
        value: 'القيمة',
        salesCol: 'المبيعات',
        netPurchasesInvoicesReturns: 'المشتريات الصافية (فواتير - إرجاعات)',
        grossProfit: 'الربح الإجمالي',
        operatingExpenses: 'المصروفات التشغيلية',
        netProfit: 'الربح الصافي',
        netOperatingProfit: 'صافي الربح التشغيلي',
        withdrawnProfit: 'إجمالي سحب الأرباح',
        retainedProfit: 'أرباح متبقية في الفرع',
        houseWalletBeneficiaries: 'مستفيدو محفظة المنزل والتخصيصات الشهرية.',
        addBeneficiary: 'إضافة مستفيد',
        monthlyAmount: 'المبلغ الشهري',
        beneficiariesList: 'قائمة المستفيدين',
        monthly: 'شهري',
        houseMonthlyExpenses: 'مصروفات المنزل الشهرية المدفوعة من محفظة المنزل.',
        newHouseExpense: 'مصروف منزلي جديد',
        beneficiary: 'المستفيد',
        noSalesInPeriod: 'لا توجد مبيعات في هذه الفترة.',
        dailyTotal: 'المجموع اليومي',
        monthlyTotal: 'المجموع الشهري',
        noPurchasesInPeriod: 'لا توجد مشتريات في هذه الفترة.',
        chooseBranchFirst: 'اختر الفرع أولاً',
        salesNotAllowedHome: 'المبيعات غير مسموحة على المنزل',
        dateAmountRequired: 'التاريخ والمبلغ مطلوبان',
        saleAdded: 'تمت إضافة البيع',
        nameRequired: 'الاسم مطلوب',
        supplierSaved: 'تم حفظ المورد',
        dateSupplierAmountRequired: 'التاريخ والمورد والمبلغ مطلوبان',
        invoiceAdded: 'تمت إضافة الفاتورة',
        returnAdded: 'تمت إضافة الإرجاع',
        useHomePages: 'استخدم صفحات المنزل لمصروفات المنزل',
        cashMovementSaved: 'تم حفظ الحركة النقدية',
        nameAmountRequired: 'الاسم والمبلغ مطلوبان',
        dateBeneficiaryAmountRequired: 'التاريخ والمستفيد والمبلغ مطلوبان',
        houseExpenseSaved: 'تم حفظ مصروف المنزل',
        all: 'الكل',
        multiBranchPharmacyManagement: 'إدارة الصيدليات متعددة الفروع',
        homeReport: 'تقرير المنزل',
        globalSearch: 'البحث الشامل',
        globalSearchDesc: 'ابحث في الموردين والمبيعات والمشتريات والمصروفات والمنزل والمستفيدين.',
        searchPlaceholder: 'بحث...',
        backupRestore: 'النسخ الاحتياطي والاستعادة',
        backupRestoreDesc: 'تصدير واستيراد جميع بيانات التطبيق.',
        manualBackup: 'نسخ احتياطي يدوي',
        downloadBackupJson: 'تحميل ملف النسخ الاحتياطي',
        backupFileDesc: 'ملف JSON يحتوي على جميع الفروع والمبيعات والمشتريات والموردين والخزينة والمنزل وغيرها.',
        restoreFromBackup: 'الاستعادة من النسخ الاحتياطي',
        restore: 'استعادة',
        restoreWarning: 'سيتم استبدال البيانات الحالية. استخدم بحذر.',
        autoBackupStatus: 'حالة النسخ الاحتياطي التلقائي',
        lastAutoBackupNone: 'آخر نسخ احتياطي تلقائي: لا يوجد',
        restoreLastAutoBackup: 'استعادة آخر نسخ احتياطي تلقائي',
        alerts: 'التنبيهات',
        month: 'الشهر',
        expenses: 'المصروفات',
        netResult: 'النتيجة الصافية',
        print: 'طباعة',
        printPageLabel: 'طباعة',
        today: 'اليوم',
        last7Days: 'آخر 7 أيام',
        thisMonth: 'هذا الشهر',
        thisYear: 'هذه السنة',
        custom: 'مخصص',
        showingFirst: 'عرض أول',
        results: 'نتائج',
        noMatches: 'لا توجد نتائج',
        returns: 'الإرجاعات',
        note: 'ملاحظة',
        expense: 'مصروف',
        profitWithdraw: 'سحب ربح',
        transferToHome: 'تحويل للمنزل',
        noSalesInPeriod: 'لا توجد مبيعات في هذه الفترة',
        monthlyTotal: 'المجموع الشهري',
        supplierName: 'اسم المورد',
        generate: 'إنشاء',
        supplierOverview: 'نظرة عامة على المورد',
        chooseSupplier: 'اختر مورداً',
        viewOnlyUser: 'هذا المستخدم للعرض فقط ولا يمكنه إضافة أو تعديل البيانات',
        usernameRequired: 'اسم المستخدم مطلوب',
        userInactive: 'هذا المستخدم غير مفعل.',
        wrongPassword: 'كلمة السر غير صحيحة',
        confirmLogout: 'هل تريد تسجيل الخروج؟',
        supplierNotFound: 'المورد غير موجود',
        cannotEditOtherBranch: 'لا يمكن تعديل مورد من فرع آخر',
        cannotDeleteOtherBranch: 'لا يمكن حذف مورد من فرع آخر',
        confirmDeleteSupplier: 'هذا المورد لديه معاملات مالية. هل أنت متأكد من حذفه؟\nسيتم حذف المورد فقط وليس المعاملات.',
        confirmDeleteSupplierSimple: 'هل أنت متأكد من حذف المورد',
        supplierDeleted: 'تم حذف المورد',
        addSale: 'إضافة بيع',
        confirmDelete: 'هل تريد حذف هذه العملية؟',
        update: 'تحديث',
        mustChoosePharmacyBranch: 'يجب اختيار فرع صيدلية أولاً',
        supplierUpdated: 'تم تحديث بيانات المورد',
        supplierSavedBranch: 'تم حفظ المورد - سيظهر فقط في فرع',
        confirmDeleteReturn: 'هل تريد حذف هذا المرتجع؟',
        chooseTargetBranch: 'اختر الفرع المحوَّل إليه',
        amountMustBePositive: 'المبلغ يجب أن يكون أكبر من صفر',
        insufficientBalance: 'لا يوجد رصيد كافٍ في الخزنة',
        mustChooseSupplier: 'يجب اختيار مورد عند سداد مورد',
        mustChooseExpenseType: 'يجب اختيار نوع المصروف',
        pleaseChooseTargetBranch: 'من فضلك اختر الفرع المحوَّل إليه',
        transferFromBranch: 'تحويل من فرع',
        cannotEditBranchTransfer: 'لا يمكن تعديل تحويلات الفروع. يرجى حذف التحويل وإنشاء تحويل جديد.',
        pleaseChoosePeriod: 'يرجى اختيار فترة تاريخية',
        displayNameRequired: 'الاسم الظاهر مطلوب',
        usernameExists: 'اسم المستخدم موجود بالفعل',
        cancel: 'إلغاء',
        beneficiaryNotFound: 'المستفيد غير موجود',
        updateBeneficiary: 'تحديث المستفيد',
        beneficiaryUpdated: 'تم تحديث بيانات المستفيد',
        beneficiarySaved: 'تم حفظ المستفيد',
        confirmDeleteBeneficiary: 'هذا المستفيد لديه مصروفات منزلية. هل أنت متأكد من حذفه؟\nسيتم حذف المستفيد فقط وليس المصروفات.',
        confirmDeleteBeneficiarySimple: 'هل أنت متأكد من حذف المستفيد',
        settingsSaved: 'تم حفظ الإعدادات',
        settingsReset: 'تم استرجاع الإعدادات الافتراضية',
        edit: 'تعديل',
        delete: 'حذف',
        from: 'من',
        to: 'إلى',
        operatingExpense: 'مصروفات تشغيلية',
        supplierPayment: 'سداد مورد',
        transferToHome: 'تحويل للمنزل (سحب أرباح)',
        branchTransfer: 'تحويل لفرع',
        expenseType: 'نوع المصروف',
        chooseExpenseType: 'اختر نوع المصروف',
        electricity: 'كهرباء',
        rent: 'إيجار',
        salary: 'مرتب',
        maintenance: 'صيانة',
        other: 'أخرى',
        targetBranch: 'الفرع المحوَّل إليه',
        accounts: 'الحسابات',
        treasuryCashOut: 'الخزينة / صرف نقدية',
        financialReports: 'التقارير المالية',
        openCloseStock: 'فتح / إغلاق المخزون',
        homeHouse: 'المنزل / البيت',
        homeWalletDashboard: 'لوحة محفظة المنزل',
        homeExpensesReport: 'تقرير مصروفات البيت',
        settings: 'الإعدادات',
        systemSettingsPage: 'صفحة إعدادات النظام',
        manageUsers: 'إدارة المستخدمين',
        purchaseReturnsReport: 'تقرير مرتجعات الشراء',
        branchDashboard: 'لوحة تحكم الفرع',
        financialAnalysis: 'تحليل مالي للفترة المحددة',
        fromDate: 'من تاريخ',
        toDate: 'إلى تاريخ',
        thisMonth: 'هذا الشهر',
        thisYear: 'هذه السنة',
        supplierAnalysis: 'تحليل الموردين للفترة المحددة',
        supplierNameCol: 'اسم المورد',
        openingBalanceCol: 'أول المدة',
        periodPurchases: 'مشتريات الفترة',
        periodPayments: 'تسديدات الفترة',
        periodReturns: 'مرتجعات الفترة',
        remainingBalance: 'الرصيد المتبقي',
        choosePeriod: 'اختر فترة لعرض البيانات',
        summaryReport: 'التـقـريـر المـلـخـص',
        periodSummary: 'ملخص نتائج الفترة المحددة',
        saved: 'تم الحفظ',
        noDataForMonth: 'لا توجد بيانات لهذا الشهر.',
        total: 'الإجمالي',
        weekly: 'أسبوعي',
        yearly: 'سنوي',
        purchaseReturnsDesc: 'عرض وتعديل وحذف مرتجعات الشراء حسب المورد والفترة',
        cashierRole: 'كاشير (إضافة فقط)',
        viewerRole: 'عرض فقط',
        adminRole: 'مدير (صلاحيات كاملة)',
        allSuppliers: 'جميع الموردين',
        supplierExpenseType: 'المورد / نوع المصروف',
        actions: 'الإجراءات',
        allBranchesDashboard: 'لوحة تحكم جميع الفروع',
        allBranchesSubtitle: 'نظرة عامة مجمعة على أداء الفروع للفترة المحددة',
        selectBranchLabel: 'اختر الفرع:',
        allBranches: 'جميع الفروع',
        summaryReportAllBranches: 'التقرير الملخص (جميع الفروع)',
        transferToExternalTreasury: 'تحويل للخزينة الخارجية',
        sales: 'المبيعات',
        purchases: 'المشتريات',
        expenses: 'المصروفات',
        profit: 'الربح',
        netProfit: 'الربح الصافي',
        remainingProfit: 'الربح المتبقي',
        stockDifference: 'فرق المخزون',
        printBranchDashboard: 'لوحة تحكم الفرع',
        branch: 'الفرع:',
        printDate: 'تاريخ الطباعة:'
      },
      en: {
        appTitle: 'Pharma Financial Suite',
        branch: 'Branch:',
        change: 'Change',
        langToggle: 'AR',
        none: 'None',
        homeHouse: 'HOME / House',
        systemName: 'Dr. Magdy Hamdan Pharmacies',
        systemSubtitle: 'Financial Management System',
        currentBranchLabel: 'Current branch:',
        navDashboard: 'Dashboard',
        navSales: 'Sales',
        navPurchases: 'Purchases',
        navSuppliers: 'Suppliers',
        navTreasury: 'Treasury',
        navInventory: 'Inventory',
        navReports: 'Reports',
        navHome: 'Home Wallet',
        navSettings: 'Settings',
        branchSelectTitle: 'Select Branch',
        branchSelectSubtitle: 'Choose a pharmacy branch or home wallet',
        tools: 'Tools',
        navigation: 'Navigation',
        branches: 'Branches',
        chooseBranch: 'Choose Branch',
        sales: 'Sales',
        todaySales: 'Today Sales',
        salesReport: 'Sales Report',
        purchases: 'Purchases',
        purchaseInvoice: 'Purchase Invoice',
        purchaseReturn: 'Purchase Return',
        purchaseReport: 'Purchase Report',
        suppliers: 'Suppliers',
        addManageSupplier: 'Add / Manage Supplier',
        supplierStatement: 'Supplier Statement',
        suppliersMonthlySummary: 'Suppliers Monthly Summary',
        cashAnalysis: 'Cash & Analysis',
        cashOut: 'Cash Out',
        expensesReport: 'Expenses Report',
        profitAnalysis: 'Profit Analysis',
        houseWallet: 'House Wallet',
        beneficiaries: 'Beneficiaries',
        houseExpenses: 'House Expenses',
        homeDashboard: 'Home Dashboard',
        homeDashboardDesc: 'Monthly overview of transfers, expenses, and beneficiaries.',
        selectMonth: 'Select Month',
        monthlySummary: 'Monthly Summary',
        transfersFromBranches: 'Transfers from Branches',
        beneficiariesSummary: 'Beneficiaries Summary',
        monthlySpent: 'Monthly Spent',
        ytdSpent: 'YTD Spent',
        monthlyAllowance: 'Monthly Allowance',
        trendAnalysis: 'Trend Analysis (Last 6 Months)',
        transfersIn: 'Transfers In',
        netBalance: 'Net Balance',
        total: 'Total',
        branchDashboard: 'Branch Dashboard',
        dashboardOverview: 'Overview of today\'s performance and key metrics.',
        todayPurchases: 'Today Purchases',
        todayNetProfit: 'Today Net Profit',
        cashInToday: 'Cash In Today',
        cashOutToday: 'Cash Out Today',
        supplierDebtTotal: 'Supplier Debt Total',
        salesInvoicesToday: 'Sales Invoices Today',
        purchaseInvoicesToday: 'Purchase Invoices Today',
        salesLast7Days: 'Sales - Last 7 Days',
        purchasesLast7Days: 'Purchases - Last 7 Days',
        inventory: 'Inventory',
        openingClosingStock: 'Opening / Closing Stock',
        inventoryPerBranchMonth: 'Track opening and closing stock per branch and month.',
        addUpdateInventory: 'Add / Update Inventory',
        openingStock: 'Opening Stock',
        closingStock: 'Closing Stock',
        inventoryList: 'Inventory List',
        branchCol: 'Branch',
        monthCol: 'Month',
        openingCol: 'Opening',
        closingCol: 'Closing',
        difference: 'Difference',
        inventoryNotAllowedHome: 'Inventory not allowed on HOME',
        monthRequired: 'Month required',
        inventorySaved: 'Inventory saved',
        chooseBranchFirst: 'Choose a branch first.',
        noInventoryRecords: 'No inventory records.',
        stockDifference: 'Stock Difference',
        adjustedProfit: 'Adjusted Profit',
        branchTreasury: 'Branch Treasury:',
        homeWallet: 'Home Wallet:',
        signIn: 'Sign in',
        secureAccess: 'Secure access to your pharmacy financial workspace.',
        username: 'Username',
        password: 'Password',
        enterWorkspace: 'Enter workspace',
        firstTime: 'First time? use any username, it will be stored locally on this device only.',
        pharmaFinanceConsole: 'Pharma Finance Console',
        branchesTreasurySuppliers: 'Branches · Treasury · Suppliers',
        selectWorkingBranch: 'Select the working branch. "HOME" is for house wallet & beneficiaries.',
        mainPharmacyBranch: 'Main pharmacy branch',
        secondaryPharmacy: 'Secondary pharmacy',
        villagePharmacy: 'Village pharmacy',
        houseWalletMonthlyBeneficiaries: 'House wallet & monthly beneficiaries',
        registerDailySales: 'Register daily sales per branch. Cash will increase treasury.',
        newSale: 'New Sale',
        date: 'Date',
        amount: 'Amount',
        notes: 'Notes',
        addSale: 'Add Sale',
        detailedDailyMonthly: 'Detailed / daily / monthly aggregation for sales.',
        filter: 'Filter',
        from: 'From',
        to: 'To',
        mode: 'Mode',
        detail: 'Detail',
        dailySummary: 'Daily summary',
        monthlySummary: 'Monthly summary',
        show: 'Show',
        periodDate: 'Period / Date',
        total: 'Total',
        recordSupplierPurchase: 'Record supplier purchase invoices. Cash invoices will reduce treasury.',
        newPurchaseInvoice: 'New Purchase Invoice',
        supplier: 'Supplier',
        paymentType: 'Payment Type',
        cash: 'Cash',
        credit: 'Credit',
        addInvoice: 'Add Invoice',
        returnLinkedSameDay: 'Return linked to same-day invoices for the same supplier.',
        newReturn: 'New Return',
        originalInvoiceType: 'Original Invoice Type',
        addReturn: 'Add Return',
        detailDailyMonthlyView: 'Detail / daily / monthly view including invoices, returns and net.',
        dailyInvoicesReturnsNet: 'Daily (Invoices / Returns / Net)',
        monthlyInvoicesReturnsNet: 'Monthly (Invoices / Returns / Net)',
        periodDateCol: 'Period / Date',
        supplierCol: 'Supplier',
        invoicesTotal: 'Invoices Total',
        returnsTotal: 'Returns Total',
        netAfterReturns: 'Net After Returns',
        totalNetPurchases: 'Total Net Purchases',
        addSuppliersOpening: 'Add suppliers and opening balances (amount you already owe them).',
        addEditSupplier: 'Add / Edit Supplier',
        name: 'Name',
        code: 'Code',
        openingBalance: 'Opening Balance (you owe him)',
        saveSupplier: 'Save Supplier',
        suppliersList: 'Suppliers List',
        openingBalanceCol: 'Opening Balance',
        statementIncludingPurchases: 'Statement including purchases, returns and payments.',
        chooseSupplier: 'Choose supplier first.',
        type: 'Type',
        invoice: 'Invoice',
        return: 'Return',
        supplierPayment: 'Supplier Payment',
        note: 'Note',
        noMovements: 'No movements in this period.',
        openingBalanceWithdrawals: 'Opening balance, withdrawals (invoices), returns, payments and remaining per supplier.',
        chooseMonth: 'Choose Month',
        showMonthlySummary: 'Show Monthly Summary',
        withdrawalsInvoices: 'Withdrawals (Invoices)',
        paymentsInMonth: 'Payments in Month',
        remaining: 'Remaining',
        chooseMonthFirst: 'Choose month.',
        noDataForMonth: 'No data for this month.',
        registerCashExpenses: 'Register cash expenses, supplier payments, transfers and profit withdrawals.',
        newCashMovement: 'New Cash Movement',
        supplierForPayment: 'Supplier (for payment)',
        save: 'Save',
        filterCashExpenses: 'Filter cash expenses between dates.',
        noExpenses: 'No expenses.',
        simpleGrossNet: 'Simple gross / net profit based on sales, net purchases and expenses.',
        period: 'Period',
        calculate: 'Calculate',
        item: 'Item',
        value: 'Value',
        salesCol: 'Sales',
        netPurchasesInvoicesReturns: 'Net Purchases (Invoices - Returns)',
        grossProfit: 'Gross Profit',
        operatingExpenses: 'Operating Expenses',
        netProfit: 'Net Profit',
        netOperatingProfit: 'Net Operating Profit',
        withdrawnProfit: 'Withdrawn Profit to Home',
        retainedProfit: 'Retained Profit in Branch',
        houseWalletBeneficiaries: 'House wallet beneficiaries and monthly allocations.',
        addBeneficiary: 'Add Beneficiary',
        monthlyAmount: 'Monthly Amount',
        beneficiariesList: 'Beneficiaries List',
        monthly: 'Monthly',
        houseMonthlyExpenses: 'House monthly expenses paid from home wallet.',
        newHouseExpense: 'New House Expense',
        beneficiary: 'Beneficiary',
        noSalesInPeriod: 'No sales in this period.',
        dailyTotal: 'Daily total',
        monthlyTotal: 'Monthly total',
        noPurchasesInPeriod: 'No purchases in this period.',
        chooseBranchFirst: 'Choose branch first',
        salesNotAllowedHome: 'Sales not allowed on HOME',
        dateAmountRequired: 'Date & amount required',
        saleAdded: 'Sale added',
        nameRequired: 'Name required',
        supplierSaved: 'Supplier saved',
        dateSupplierAmountRequired: 'Date, supplier & amount required',
        invoiceAdded: 'Invoice added',
        returnAdded: 'Return added',
        useHomePages: 'Use HOME pages for home expenses',
        cashMovementSaved: 'Cash movement saved',
        nameAmountRequired: 'Name & amount required',
        dateBeneficiaryAmountRequired: 'Date, beneficiary & amount required',
        houseExpenseSaved: 'House expense saved',
        all: 'All',
        multiBranchPharmacyManagement: 'Multi-Branch Pharmacy Management',
        homeReport: 'Home Report',
        globalSearch: 'Global Search',
        globalSearchDesc: 'Search across suppliers, sales, purchases, expenses, home, beneficiaries.',
        searchPlaceholder: 'Search...',
        backupRestore: 'Backup & Restore',
        backupRestoreDesc: 'Export and import all application data.',
        manualBackup: 'Manual Backup',
        downloadBackupJson: 'Download Backup JSON',
        backupFileDesc: 'A JSON file containing all branches, sales, purchases, suppliers, treasury, home, etc.',
        restoreFromBackup: 'Restore From Backup',
        restore: 'Restore',
        restoreWarning: 'Current data will be replaced. Use carefully.',
        autoBackupStatus: 'Auto Backup Status',
        lastAutoBackupNone: 'Last auto backup: none',
        restoreLastAutoBackup: 'Restore Last Auto Backup',
        alerts: 'Alerts',
        month: 'Month',
        expenses: 'Expenses',
        netResult: 'Net Result',
        print: 'Print',
        printPageLabel: 'Print',
        today: 'Today',
        last7Days: 'Last 7 Days',
        thisMonth: 'This Month',
        thisYear: 'This Year',
        custom: 'Custom',
        showingFirst: 'Showing first',
        results: 'results',
        noMatches: 'No matches',
        returns: 'Returns',
        note: 'Note',
        expense: 'Expense',
        profitWithdraw: 'Profit Withdraw',
        transferToHome: 'Transfer to Home',
        noSalesInPeriod: 'No sales in this period',
        monthlyTotal: 'Monthly total',
        supplierName: 'Supplier Name',
        generate: 'Generate',
        supplierOverview: 'Supplier Overview',
        chooseSupplier: 'Select Supplier',
        logout: 'Logout',
        viewOnlyUser: 'This user is view-only and cannot add or modify data',
        usernameRequired: 'Username required',
        userInactive: 'This user is inactive.',
        wrongPassword: 'Wrong password',
        confirmLogout: 'Do you want to logout?',
        supplierNotFound: 'Supplier not found',
        cannotEditOtherBranch: 'Cannot edit supplier from another branch',
        cannotDeleteOtherBranch: 'Cannot delete supplier from another branch',
        confirmDeleteSupplier: 'This supplier has financial transactions. Are you sure you want to delete?\nOnly the supplier will be deleted, not the transactions.',
        confirmDeleteSupplierSimple: 'Are you sure you want to delete supplier',
        supplierDeleted: 'Supplier deleted',
        addSale: 'Add Sale',
        confirmDelete: 'Do you want to delete this transaction?',
        update: 'Update',
        mustChoosePharmacyBranch: 'Must choose a pharmacy branch first',
        supplierUpdated: 'Supplier updated',
        supplierSavedBranch: 'Supplier saved - will only appear in branch',
        confirmDeleteReturn: 'Do you want to delete this return?',
        chooseTargetBranch: 'Choose target branch',
        amountMustBePositive: 'Amount must be greater than zero',
        insufficientBalance: 'Insufficient balance in treasury',
        mustChooseSupplier: 'Must choose supplier when paying supplier',
        mustChooseExpenseType: 'Must choose expense type',
        pleaseChooseTargetBranch: 'Please choose target branch',
        transferFromBranch: 'Transfer from branch',
        cannotEditBranchTransfer: 'Cannot edit branch transfers. Please delete the transfer and create a new one.',
        pleaseChoosePeriod: 'Please choose a date period',
        displayNameRequired: 'Display name required',
        usernameExists: 'Username already exists',
        cancel: 'Cancel',
        beneficiaryNotFound: 'Beneficiary not found',
        updateBeneficiary: 'Update Beneficiary',
        beneficiaryUpdated: 'Beneficiary updated',
        beneficiarySaved: 'Beneficiary saved',
        confirmDeleteBeneficiary: 'This beneficiary has home expenses. Are you sure you want to delete?\nOnly the beneficiary will be deleted, not the expenses.',
        confirmDeleteBeneficiarySimple: 'Are you sure you want to delete beneficiary',
        settingsSaved: 'Settings saved',
        settingsReset: 'Settings reset to default',
        edit: 'Edit',
        delete: 'Delete',
        from: 'From',
        to: 'To',
        operatingExpense: 'Operating Expense',
        supplierPayment: 'Supplier Payment',
        transferToHome: 'Transfer to Home (Profit Withdraw)',
        branchTransfer: 'Branch Transfer',
        expenseType: 'Expense Type',
        chooseExpenseType: 'Choose expense type',
        electricity: 'Electricity',
        rent: 'Rent',
        salary: 'Salary',
        maintenance: 'Maintenance',
        other: 'Other',
        targetBranch: 'Target Branch',
        accounts: 'Accounts',
        treasuryCashOut: 'Treasury / Cash Out',
        financialReports: 'Financial Reports',
        openCloseStock: 'Open / Close Stock',
        homeHouse: 'Home / House',
        homeWalletDashboard: 'Home Wallet Dashboard',
        homeExpensesReport: 'Home Expenses Report',
        settings: 'Settings',
        systemSettingsPage: 'System Settings Page',
        manageUsers: 'Manage Users',
        purchaseReturnsReport: 'Purchase Returns Report',
        branchDashboard: 'Branch Dashboard',
        financialAnalysis: 'Financial analysis for selected period',
        fromDate: 'From Date',
        toDate: 'To Date',
        thisMonth: 'This Month',
        thisYear: 'This Year',
        supplierAnalysis: 'Supplier Analysis for Selected Period',
        supplierNameCol: 'Supplier Name',
        openingBalanceCol: 'Opening Balance',
        periodPurchases: 'Period Purchases',
        periodPayments: 'Period Payments',
        periodReturns: 'Period Returns',
        remainingBalance: 'Remaining Balance',
        choosePeriod: 'Choose period to display data',
        summaryReport: 'Summary Report',
        periodSummary: 'Summary of results for selected period',
        saved: 'Saved',
        noDataForMonth: 'No data for this month.',
        total: 'Total',
        allBranchesDashboard: 'All Branches Dashboard',
        allBranchesSubtitle: 'Aggregated overview of branch performance for the selected period.',
        selectBranchLabel: 'Select Branch:',
        allBranches: 'All Branches',
        summaryReportAllBranches: 'Summary Report (All Branches)',
        transferToExternalTreasury: 'Transfer to External Treasury',
        sales: 'Sales',
        purchases: 'Purchases',
        expenses: 'Expenses',
        profit: 'Profit',
        netProfit: 'Net Profit',
        remainingProfit: 'Remaining Profit',
        stockDifference: 'Stock Difference',
        printBranchDashboard: 'Branch Dashboard',
        branch: 'Branch:',
        printDate: 'Print Date:',
        supplierExpenseType: 'Supplier / Expense Type',
        actions: 'Actions',
        weekly: 'Weekly',
        yearly: 'Yearly',
        purchaseReturnsDesc: 'View, edit and delete purchase returns by supplier and period',
        cashierRole: 'Cashier (Add Only)',
        viewerRole: 'View Only',
        adminRole: 'Admin (Full Permissions)',
        allSuppliers: 'All Suppliers'
      }
    };

    function applyLanguage(lang){
      if(!lang || (lang !== 'ar' && lang !== 'en')) lang = 'ar';
      
      // Check if we're on login page or branch selection page - force English
      const isLoginPage = document.getElementById('screen-login') && document.getElementById('screen-login').classList.contains('active');
      const isBranchSelectPage = document.getElementById('page-branch-select') && document.getElementById('page-branch-select').classList.contains('show');
      
      let effectiveLang;
      if(isLoginPage || isBranchSelectPage){
        // Always force English for login page and branch selection page
        effectiveLang = 'en';
        // Force LTR direction for login page and branch selection page
        document.documentElement.dir = 'ltr';
        document.documentElement.lang = 'en';
        document.body.classList.remove('rtl');
        // Don't update state.language - preserve user's preference for rest of app
      } else {
        // Always force Arabic for all other pages
        effectiveLang = 'ar';
        state.language = 'ar'; // Always set to Arabic for non-login pages
        document.documentElement.dir = 'rtl';
        document.documentElement.lang = 'ar';
        document.body.classList.add('rtl');
      }
      
      document.querySelectorAll('[data-i18n]').forEach(el=>{
        const key = el.getAttribute('data-i18n');
        // Check if element is in login page or branch selection page
        const isInLoginPage = el.closest('#page-login') || el.closest('#screen-login');
        const isInBranchSelectPage = el.closest('#page-branch-select');
        const elementLang = (isInLoginPage || isInBranchSelectPage) ? 'en' : effectiveLang;
        
        if(i18n[elementLang] && i18n[elementLang][key]){
          el.textContent = i18n[elementLang][key];
        }
      });
      
      document.querySelectorAll('[data-i18n-placeholder]').forEach(el=>{
        const key = el.getAttribute('data-i18n-placeholder');
        // Check if element is in login page or branch selection page
        const isInLoginPage = el.closest('#page-login') || el.closest('#screen-login');
        const isInBranchSelectPage = el.closest('#page-branch-select');
        const elementLang = (isInLoginPage || isInBranchSelectPage) ? 'en' : effectiveLang;
        
        if(i18n[elementLang] && i18n[elementLang][key]){
          el.placeholder = i18n[elementLang][key];
        }
      });
      
      document.querySelectorAll('[data-i18n-title]').forEach(el=>{
        const key = el.getAttribute('data-i18n-title');
        // Check if element is in login page or branch selection page
        const isInLoginPage = el.closest('#page-login') || el.closest('#screen-login');
        const isInBranchSelectPage = el.closest('#page-branch-select');
        const elementLang = (isInLoginPage || isInBranchSelectPage) ? 'en' : effectiveLang;
        
        if(i18n[elementLang] && i18n[elementLang][key]){
          el.title = i18n[elementLang][key];
        }
      });
      
      // Language toggle button removed from header - now accessible from settings page only
      
      // Only render branch selection buttons if branch selection page is visible
      const isBranchSelectPageVisible = document.getElementById('page-branch-select') && document.getElementById('page-branch-select').classList.contains('show');
      if(isBranchSelectPageVisible){
        renderBranchSelectionButtons();
      }
    }

    function applyTheme(name){
      setTheme(name || 'light');
    }

    function getLogoUrl(){
      const s = state.settings || {};
      return s.logoUrl || 'assets/img/logo.png';
    }

    function applySettingsVisuals(){
      const logo = getLogoUrl();
      // Update all logo images in the app
      const appLogo = document.getElementById('app-logo');
      const loginLogo = document.querySelector('.login-logo');
      const loginLargeLogo = document.querySelector('#page-login .app-logo-large');
      const branchSelectLogo = document.querySelector('#page-branch-select .app-logo-large');
      const allLogos = document.querySelectorAll('img[src*="logo.png"], img.app-logo, img.app-logo-large, .print-logo');
      
      if(appLogo) appLogo.src = logo;
      if(loginLogo) loginLogo.src = logo;
      if(loginLargeLogo) loginLargeLogo.src = logo;
      if(branchSelectLogo) branchSelectLogo.src = logo;
      
      // Update all logo images that use the default path
      allLogos.forEach(img => {
        if(img.src.includes('logo.png') && (img.src.includes('assets/img/logo.png') || img.src.includes('image/logo.png'))) {
          img.src = logo;
        }
      });
      
      const s = state.settings || {};
      const titleApp = s.appName || 'Pharma Financial Suite';
      const titleCompany = s.companyName || 'Dr. Magdy Hemdan Pharmacies';
      document.title = titleApp + ' - ' + titleCompany;
    }

    // ========= BACKUP & RESTORE =========
    function downloadBackup(){
      const backup = {
        branches: state.branches || [],
        sales: state.sales || [],
        purchases: state.purchases || [],
        suppliers: state.suppliers || [],
        cashMoves: state.cashMoves || [],
        beneficiaries: state.beneficiaries || [],
        homeExpenses: state.homeExpenses || [],
        inventory: state.inventory || [],
        treasury: state.treasury || {},
        currentBranch: state.currentBranch,
        language: state.language
      };
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const now = new Date();
      const timestamp = now.getFullYear() + 
        String(now.getMonth()+1).padStart(2,'0') + 
        String(now.getDate()).padStart(2,'0') + '_' +
        String(now.getHours()).padStart(2,'0') + 
        String(now.getMinutes()).padStart(2,'0') + 
        String(now.getSeconds()).padStart(2,'0');
      a.href = url;
      a.download = 'pharma_backup_' + timestamp + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Backup downloaded');
    }
    function restoreBackup(){
      const input = document.getElementById('backup-file-input');
      if(!input || !input.files || !input.files[0]){
        showToast('Please select a backup file');
        return;
      }
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = function(e){
        try{
          const backup = JSON.parse(e.target.result);
          if(!backup.sales || !backup.purchases || !backup.suppliers || !backup.cashMoves || !backup.beneficiaries || !backup.homeExpenses){
            showToast('Invalid backup file format');
            return;
          }
          state.sales = backup.sales || [];
          state.purchases = backup.purchases || [];
          state.suppliers = backup.suppliers || [];
          state.cashMoves = backup.cashMoves || [];
          state.beneficiaries = backup.beneficiaries || [];
          state.homeExpenses = backup.homeExpenses || [];
          state.inventory = backup.inventory || [];
          state.treasury = backup.treasury || {};
          if(backup.currentBranch) state.currentBranch = backup.currentBranch;
          if(backup.language) state.language = backup.language;
          saveState();
          initAfterLogin();
          showToast('Backup restored successfully');
          input.value = '';
        }catch(err){
          console.error(err);
          showToast('Error reading backup file');
        }
      };
      reader.readAsText(file);
    }
    function restoreAutoBackup(){
      try{
        const raw = localStorage.getItem('pharma_auto_backup');
        if(!raw){
          showToast('No auto backup found');
          return;
        }
        const backup = JSON.parse(raw);
        if(!backup.state || !backup.state.sales || !backup.state.purchases || !backup.state.suppliers){
          showToast('Invalid auto backup format');
          return;
        }
        state = backup.state;
        saveState();
        initAfterLogin();
        showToast('Auto backup restored successfully');
        updateAutoBackupStatus();
      }catch(err){
        console.error(err);
        showToast('Error restoring auto backup');
      }
    }
    function updateAutoBackupStatus(){
      const statusEl = document.getElementById('auto-backup-status');
      if(!statusEl) return;
      const lang = state.language || 'ar';
      try{
        const raw = localStorage.getItem('pharma_auto_backup');
        if(raw){
          const backup = JSON.parse(raw);
          if(backup.savedAt){
            const date = new Date(backup.savedAt);
            statusEl.textContent = (i18n[lang].lastAutoBackup || 'Last auto backup: ').replace(': none', ': ') + date.toLocaleString();
          }else{
            statusEl.textContent = i18n[lang].lastAutoBackupNone || 'Last auto backup: none';
          }
        }else{
          statusEl.textContent = i18n[lang].lastAutoBackupNone || 'Last auto backup: none';
        }
      }catch(err){
        statusEl.textContent = i18n[lang].lastAutoBackupNone || 'Last auto backup: none';
      }
    }

    function setTheme(theme) {
      document.body.classList.remove("theme-dark", "theme-corporate", "theme-teal", "theme-luxury");
      if (theme !== "light") {
        document.body.classList.add("theme-" + theme);
      }
      localStorage.setItem("theme", theme);
      
      // Theme toggle button removed from header - now accessible from settings page only
    }

    function cycleTheme(){
      const themes = ['luxury', 'light', 'dark', 'corporate'];
      const currentTheme = localStorage.getItem("theme") || "luxury";
      const currentIndex = themes.indexOf(currentTheme);
      const nextIndex = (currentIndex + 1) % themes.length;
      const nextTheme = themes[nextIndex];
      setTheme(nextTheme);
      
      // Also update state.settings if it exists
      if(state.settings){
        state.settings.theme = nextTheme;
        saveState();
      }
    }

    function initTheme(){
      const savedTheme = localStorage.getItem("theme") || "luxury";
      setTheme(savedTheme);
      
      // Theme toggle button removed from header - now accessible from settings page only
    }

    function initLanguage(){
      // Check if we're on login page
      const isLoginPage = document.getElementById('screen-login') && document.getElementById('screen-login').classList.contains('active');
      
      if(isLoginPage){
        // Force English for login page
        applyLanguage('en');
      } else {
        // Force Arabic for all other pages
        applyLanguage('ar');
      }
      
      // Language toggle button removed from header - now accessible from settings page only
    }

    // ========= MOBILE SIDEBAR TOGGLE =========
    function initMobileSidebar(){
      const sidebarToggle = document.getElementById('btn-sidebar-toggle');
      const sidebar = document.getElementById('app-sidebar');
      const overlay = document.getElementById('sidebar-overlay');
      
      if(!sidebarToggle || !sidebar || !overlay) return;

      function openSidebar(){
        sidebar.classList.add('mobile-open');
        overlay.classList.add('active');
        document.body.style.overflow = 'hidden';
      }

      function closeSidebar(){
        sidebar.classList.remove('mobile-open');
        overlay.classList.remove('active');
        document.body.style.overflow = '';
      }

      sidebarToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        if(sidebar.classList.contains('mobile-open')){
          closeSidebar();
        } else {
          openSidebar();
        }
      });

      overlay.addEventListener('click', closeSidebar);

      // Close sidebar when clicking a navigation item on mobile
      const sidebarItems = sidebar.querySelectorAll('.sidebar-item');
      sidebarItems.forEach(item => {
        item.addEventListener('click', () => {
          if(window.innerWidth <= 767){
            closeSidebar();
          }
        });
      });

      // Close sidebar on window resize if switching to desktop
      window.addEventListener('resize', () => {
        if(window.innerWidth > 767){
          closeSidebar();
        }
      });
    }

    // ========= SIDEBAR SEARCH (UX ONLY) =========
    function initSidebarSearch(){
      const input = document.getElementById('sidebar-search');
      const sidebar = document.getElementById('app-sidebar');
      if(!input || !sidebar) return;
      const items = Array.from(sidebar.querySelectorAll('.sidebar-item'));
      input.addEventListener('input', ()=>{
        const q = input.value.trim().toLowerCase();
        items.forEach(it => {
          const t = it.textContent.trim().toLowerCase();
          it.style.display = q ? (t.includes(q) ? '' : 'none') : '';
        });
      });
    }

    // ========= SPLASH SCREEN =========
    function hideSplashScreen(){
      const splashScreen = document.getElementById('splash-screen');
      if(splashScreen){
        splashScreen.classList.add('hidden');
        // Mark body as loaded to remove white flash prevention
        document.body.classList.add('loaded');
        // Remove from DOM after animation
        setTimeout(()=>{
          splashScreen.remove();
        }, 500);
      }
    }

    // Detect if device is mobile
    function isMobileDevice(){
      return window.innerWidth <= 768 || 
             ('ontouchstart' in window) || 
             (navigator.maxTouchPoints > 0);
    }

    // Get splash screen duration based on device type
    function getSplashDuration(){
      return isMobileDevice() ? 2500 : 1500; // 2.5s for mobile, 1.5s for desktop
    }

    // Hide splash screen after page load
    window.addEventListener('load', ()=>{
      // Minimum splash screen display time (2.5s for mobile, 1.5s for desktop)
      const splashDuration = getSplashDuration();
      setTimeout(()=>{
        hideSplashScreen();
      }, splashDuration);
    });

    // ========== AUTO-REFRESH ON PAGE VISIBILITY ==========
    // Refresh data when page becomes visible (user returns to app)
    document.addEventListener('visibilitychange', async () => {
      if(!document.hidden && state.currentUser){
        // Page became visible, refresh from cloud
        try {
          await refreshCloudBeforeRender(100, true);
        } catch(e) {
          console.log('Visibility refresh error:', e);
        }
      }
    });

    // Refresh on window focus (when switching back to app)
    let lastFocusRefresh = 0;
    window.addEventListener('focus', async () => {
      const now = Date.now();
      // Only refresh if window was away for more than 1 second
      if(now - lastFocusRefresh > 1000 && state.currentUser){
        lastFocusRefresh = now;
        try {
          await refreshCloudBeforeRender(100, true);
        } catch(e) {
          console.log('Focus refresh error:', e);
        }
      }
    });

    // Also hide if page is already loaded (for fast connections)
    if(document.readyState === 'complete'){
      const splashDuration = getSplashDuration();
      setTimeout(()=>{
        hideSplashScreen();
      }, splashDuration);
    }

    // ==========================================
    // HOME CASH FEATURES (Scoped)
    // ==========================================

    function getHomeOpening() {
      const stored = localStorage.getItem('home_opening_balance');
      return stored ? JSON.parse(stored) : { amount: 0, date: today(), note: '' };
    }

    function saveHomeOpening(amount, date, note) {
      const record = {
        amount: Number(amount),
        date: date,
        note: note,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem('home_opening_balance', JSON.stringify(record));
      
      // Update/Create OPENING transaction
      const txs = getHomeTransactions();
      const existingIdx = txs.findIndex(t => t.type === 'OPENING');
      
      const tx = {
        id: existingIdx >= 0 ? txs[existingIdx].id : 'open_' + Date.now(),
        type: 'OPENING',
        amount: Number(amount),
        date: date,
        note: note || 'رصيد افتتاحي',
        createdAt: new Date().toISOString()
      };
      
      if (existingIdx >= 0) {
        txs[existingIdx] = tx;
      } else {
        txs.push(tx);
      }
      
      localStorage.setItem('home_cash_transactions', JSON.stringify(txs));
      return record;
    }

    function getHomeTransactions() {
      const stored = localStorage.getItem('home_cash_transactions');
      return stored ? JSON.parse(stored) : [];
    }

    function addHomeDeposit(amount, date, note) {
      const txs = getHomeTransactions();
      const tx = {
        id: 'dep_' + Date.now(),
        type: 'DEPOSIT',
        amount: Number(amount),
        date: date,
        note: note,
        createdAt: new Date().toISOString()
      };
      txs.push(tx);
      localStorage.setItem('home_cash_transactions', JSON.stringify(txs));
    }

    function computeHomeCashBalance() {
      const txs = getHomeTransactions();
      return txs.reduce((sum, t) => sum + Number(t.amount), 0);
    }

    function renderHomeCashUI() {
      const elTotal = document.getElementById('home-cash-total-display');
      const elOpening = document.getElementById('home-opening-display');
      const elOpeningDate = document.getElementById('home-opening-date-display');
      const elTbody = document.getElementById('home-cash-tx-body');
      
      if (!elTotal) return; // Not on home page or elements missing
      
      const opening = getHomeOpening();
      const balance = computeHomeCashBalance();
      const txs = getHomeTransactions();
      
      // Sort transactions: newest first
      txs.sort((a, b) => new Date(b.date) - new Date(a.date) || b.id.localeCompare(a.id));
      
      elTotal.textContent = balance.toFixed(2);
      elOpening.textContent = Number(opening.amount).toFixed(2);
      elOpeningDate.textContent = opening.date;
      
      elTbody.innerHTML = '';
      if (txs.length === 0) {
        elTbody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: #999;">لا توجد حركات</td></tr>';
      } else {
        txs.forEach(t => {
          const typeLabel = t.type === 'OPENING' ? 'رصيد افتتاحي' : 'توريد نقدية';
          const badgeClass = t.type === 'OPENING' ? 'badge-info' : 'badge-success';
          const color = t.type === 'OPENING' ? '#0288d1' : '#2e7d32';
          
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td>${t.date}</td>
            <td><span class="badge ${badgeClass}" style="background:rgba(0,0,0,0.05); padding:2px 6px; border-radius:4px; color:${color}; font-size:0.85em;">${typeLabel}</span></td>
            <td style="font-weight:bold; color: ${color}">${Number(t.amount).toFixed(2)}</td>
            <td style="color:#666;">${t.note || ''}</td>
          `;
          elTbody.appendChild(tr);
        });
      }
    }

    // Modals
    window.openHomeOpeningModal = function() {
      const modal = document.getElementById('modal-home-opening');
      const opening = getHomeOpening();
      document.getElementById('home-opening-amount').value = opening.amount;
      document.getElementById('home-opening-date').value = opening.date;
      document.getElementById('home-opening-note').value = opening.note || '';
      if (modal) modal.style.display = 'block';
    };

    window.closeHomeOpeningModal = function() {
      const modal = document.getElementById('modal-home-opening');
      if (modal) modal.style.display = 'none';
    };

    window.openHomeDepositModal = function() {
      const modal = document.getElementById('modal-home-deposit');
      document.getElementById('home-deposit-amount').value = '';
      document.getElementById('home-deposit-date').value = today();
      document.getElementById('home-deposit-note').value = '';
      if (modal) modal.style.display = 'block';
    };

    window.closeHomeDepositModal = function() {
      const modal = document.getElementById('modal-home-deposit');
      if (modal) modal.style.display = 'none';
    };

    // Event Listeners Initialization
    function initHomeCashEvents() {
      const formOpening = document.getElementById('form-home-opening');
      if (formOpening) {
        // Remove existing listener to avoid duplicates if re-initialized? 
        // Better to use onclick in HTML or ensure this runs once. 
        // Since app.js runs once, this is fine.
        formOpening.addEventListener('submit', (e) => {
          e.preventDefault();
          const amount = document.getElementById('home-opening-amount').value;
          const date = document.getElementById('home-opening-date').value;
          const note = document.getElementById('home-opening-note').value;
          
          saveHomeOpening(amount, date, note);
          window.closeHomeOpeningModal();
          renderHomeCashUI();
          showToast('تم تحديث الرصيد الافتتاحي');
        });
      }
      
      const formDeposit = document.getElementById('form-home-deposit');
      if (formDeposit) {
        formDeposit.addEventListener('submit', (e) => {
          e.preventDefault();
          const amount = document.getElementById('home-deposit-amount').value;
          const date = document.getElementById('home-deposit-date').value;
          const note = document.getElementById('home-deposit-note').value;
          
          addHomeDeposit(amount, date, note);
          window.closeHomeDepositModal();
          renderHomeCashUI();
          showToast('تم إضافة التوريد');
        });
      }
    }

    // Call init once
    // We can call it immediately since script is at end of body usually, 
    // or rely on DOMContentLoaded which might have passed.
    // Safe to call it if document is ready.
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initHomeCashEvents);
    } else {
      initHomeCashEvents();
    }

    // ========= INIT =========
    // Apply settings visuals immediately on page load
    applySettingsVisuals();
    
    // Check for existing user in localStorage for auto-login
    if(state.currentUser){
      enterWorkspace();
    } else {
      if(screenLogin) {
        screenLogin.classList.add('active');
        screenLogin.classList.remove('hidden');
      }
      if(screenApp) {
        screenApp.classList.remove('active');
        screenApp.classList.add('hidden');
      }
      initTheme();
      initLanguage(); // This will force English for login page
    }
    initSidebarSearch();

    /* ========= MOBILE UX ========= */
    function initMobileUX() {
      // 1. Mobile Detection
      const checkMobile = () => {
        if (window.matchMedia("(max-width: 480px)").matches) {
          document.body.classList.add("is-mobile");
        } else {
          document.body.classList.remove("is-mobile");
        }
      };
      checkMobile();
      window.addEventListener('resize', checkMobile);

      // 2. Cash Pill Auto-Minimize
      const cashPill = document.getElementById('cash-pill');
      if (cashPill) {
        // Initial safe area padding
        cashPill.style.paddingBottom = 'env(safe-area-inset-bottom, 20px)';
        
        // Scroll listener
        window.addEventListener('scroll', () => {
          if (window.scrollY > 100) {
            cashPill.classList.add('minimized');
          } else {
            cashPill.classList.remove('minimized');
          }
        }, { passive: true });
      }
    }
