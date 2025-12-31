(() => {
  const LS_KEY = 'pharmaFinanceState_v1';
  const ctxKey = 'pharma_print_context';

  const fmt = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP' });
  const fmtNum = new Intl.NumberFormat('ar-EG');

  function nowStr() {
    return new Date().toLocaleString('ar-EG', { hour12: false });
  }

  function parseDate(s) {
    if (!s) return null;
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function withinRange(dateStr, fromStr, toStr) {
    const d = parseDate(dateStr);
    if (!d) return false;
    const f = parseDate(fromStr);
    const t = parseDate(toStr);
    if (f && d < f) return false;
    if (t && d > t) return false;
    return true;
  }

  function getState() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
  }

  function getContext() {
    try { return JSON.parse(localStorage.getItem(ctxKey) || '{}'); } catch { return {}; }
  }

  function setupButtons() {
    const btnPrint = document.getElementById('btn-print');
    const btnDownload = document.getElementById('btn-download');
    if (btnPrint) btnPrint.addEventListener('click', () => window.print());
    if (btnDownload) btnDownload.addEventListener('click', () => window.print());
  }

  function setDir(state) {
    const lang = (state && state.language) || 'ar';
    const rtl = lang === 'ar';
    document.documentElement.lang = rtl ? 'ar' : 'en';
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  }

  // --- Render Helpers ---

  function renderMeta(items) {
    const container = document.getElementById('meta-container');
    if (!container) return;
    container.innerHTML = '';
    items.forEach(item => {
      const div = document.createElement('div');
      div.className = 'meta-item';
      div.innerHTML = `<span>${item.label}:</span> <strong>${item.value}</strong>`;
      container.appendChild(div);
    });
    const dateDiv = document.createElement('div');
    dateDiv.className = 'meta-item';
    dateDiv.innerHTML = `<span>تاريخ الطباعة:</span> <strong>${nowStr()}</strong>`;
    container.appendChild(dateDiv);
  }

  function generateQR(){}

  function renderKPIs(mainCards, miniCards = []) {
    const container = document.getElementById('kpi-container');
    if (!container) return;
    container.innerHTML = '';

    if (mainCards.length > 0) {
      const section = document.createElement('section');
      section.className = 'report-section';
      section.innerHTML = '<h3 class="section-title-bar">ملخص التقرير</h3>';
      
      const grid = document.createElement('div');
      grid.className = 'kpi-grid';
      
      mainCards.forEach(card => {
        const div = document.createElement('div');
        div.className = `kpi-card kpi-${card.color || 'blue'}`;
        div.innerHTML = `
          <div class="kpi-label">${card.label}</div>
          <div class="kpi-value">${card.value}</div>
        `;
        grid.appendChild(div);
      });
      section.appendChild(grid);

      if (miniCards.length > 0) {
        const miniGrid = document.createElement('div');
        miniGrid.className = 'mini-grid';
        miniCards.forEach(card => {
          const div = document.createElement('div');
          div.className = 'mini-card';
          div.innerHTML = `
            <div class="mini-label">${card.label}</div>
            <div class="mini-value">${card.value}</div>
          `;
          miniGrid.appendChild(div);
        });
        section.appendChild(miniGrid);
      }
      container.appendChild(section);
    }
  }

  function renderTable(title, headers, rows) {
    const container = document.getElementById('table-container');
    if (!container) return;
    container.innerHTML = '';

    const section = document.createElement('section');
    section.className = 'report-section table-section';
    if (title) {
      section.innerHTML = `<h3 class="section-title-bar">${title}</h3>`;
    }

    const responsive = document.createElement('div');
    responsive.className = 'table-responsive';

    const table = document.createElement('table');
    table.className = 'report-table';

    // Header
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    headers.forEach(h => {
      const th = document.createElement('th');
      th.textContent = h;
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);
    table.appendChild(thead);

    // Body
    const tbody = document.createElement('tbody');
    rows.forEach(row => {
      const tr = document.createElement('tr');
      row.cells.forEach((cell, idx) => {
        const td = document.createElement('td');
        td.innerHTML = cell; // Allow HTML for formatting
        if (row.redIndex === idx) td.className = 'remaining-red';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    responsive.appendChild(table);
    section.appendChild(responsive);
    container.appendChild(section);
  }

  function renderGenericHTML(html) {
    const container = document.getElementById('table-container');
    if (container) {
      container.innerHTML = `<section class="report-section"><h3 class="section-title-bar">بيانات التقرير</h3>${html}</section>`;
    }
  }

  function updateCoverPage(){}

  // --- Report Type Logic ---

  function renderSupplierReport(ctx, state) {
    const supplier = (state.suppliers || []).find(s => String(s.id) === String(ctx.supplierId));
    const branch = ctx.branch || state.currentBranch || '';
    const fromDate = ctx.fromDate || '';
    const toDate = ctx.toDate || '';

    // Meta
    renderMeta([
      { label: 'المورد', value: supplier ? supplier.name : '—' },
      { label: 'رقم المورد', value: supplier ? supplier.id : '—' },
      { label: 'الهاتف', value: supplier ? supplier.phone : '—' },
      { label: 'الفرع', value: branch }
    ]);

    // Data
    const purchases = (state.purchases || [])
      .filter(p => String(p.supplierId) === String(ctx.supplierId))
      .filter(p => p.branch === branch)
      .filter(p => withinRange(p.date, fromDate, toDate));

    const payments = (state.cashMoves || [])
      .filter(c => (c.type === 'supplierPayment' || c.type === 'SupplierPayment'))
      .filter(c => String(c.supplierId) === String(ctx.supplierId))
      .filter(c => c.branch === branch)
      .filter(c => withinRange(c.date, fromDate, toDate));

    let invTotal = 0, retTotal = 0, paidTotal = 0;
    purchases.forEach(p => { if (p.kind === 'invoice') invTotal += Number(p.amount||0); else retTotal += Number(p.amount||0); });
    payments.forEach(c => { paidTotal += Number(c.amount||0); });
    
    const opening = supplier ? Number(supplier.opening || 0) : 0;
    const netPurch = invTotal - retTotal;
    const debt = opening + netPurch - paidTotal;

    // KPIs
    renderKPIs([
      { label: 'إجمالي المديونية', value: fmt.format(debt), color: 'red' },
      { label: 'إجمالي المشتريات', value: fmt.format(netPurch), color: 'orange' },
      { label: 'إجمالي المدفوعات', value: fmt.format(paidTotal), color: 'green' }
    ], [
      { label: 'عدد الفواتير', value: purchases.filter(p => p.kind === 'invoice').length },
      { label: 'فواتير آجلة', value: purchases.filter(p => p.kind === 'invoice' && p.paytype === 'credit').length },
      { label: 'فواتير مكتملة', value: purchases.filter(p => p.kind === 'invoice' && p.paytype === 'cash').length }
    ]);

    // Table
    purchases.sort((a,b) => String(a.date||'').localeCompare(String(b.date||'')));
    const rows = purchases.map(p => {
      const amt = Number(p.amount||0);
      const isReturn = p.kind !== 'invoice';
      const remaining = (p.kind === 'invoice' && p.paytype === 'credit') ? amt : 0;
      return {
        cells: [
          p.date || '',
          p.id || '',
          p.kind === 'invoice' ? 'فاتورة' : 'مرتجع',
          p.paytype === 'cash' ? 'نقدي' : (p.paytype === 'credit' ? 'آجل' : '—'),
          isReturn ? `<span class="amount-negative">${fmt.format(-amt)}</span>` : fmt.format(amt),
          fmt.format(remaining)
        ],
        redIndex: 5 // Remaining column
      };
    });

    renderTable('حركات المورد', ['التاريخ', 'رقم المستند', 'النوع', 'الدفع', 'المبلغ', 'المتبقي'], rows);
  }

  function renderInvoice(ctx, state) {
    let record, typeLabel, items = [];
    
    if (ctx.invoiceType === 'sale') {
      record = (state.sales || []).find(s => String(s.id) === String(ctx.invoiceId));
      typeLabel = 'فاتورة بيع';
    } else {
      record = (state.purchases || []).find(p => String(p.id) === String(ctx.invoiceId));
      typeLabel = 'فاتورة شراء';
    }

    if (!record) {
      renderGenericHTML('<div class="error">Invoice not found</div>');
      return;
    }

    const branch = record.branch || state.currentBranch || '—';
    const amount = Number(record.amount || 0);

    renderMeta([
      { label: 'نوع الفاتورة', value: typeLabel },
      { label: 'رقم الفاتورة', value: record.id },
      { label: 'التاريخ', value: record.date },
      { label: 'الفرع', value: branch }
    ]);

    // Simple KPIs for single invoice
    renderKPIs([
      { label: 'إجمالي الفاتورة', value: fmt.format(amount), color: 'green' }
    ]);

    // Items Table (if items exist, otherwise description)
    const rows = [];
    if (record.notes) {
      rows.push({ cells: ['ملاحظات', record.notes] });
    }
    rows.push({ cells: ['الإجمالي', fmt.format(amount)] });

    renderTable('تفاصيل الفاتورة', ['البيان', 'القيمة'], rows);
  }

  function renderSimpleList(ctx, state, listType) {
    const branch = ctx.branch || state.currentBranch || '';
    const from = ctx.fromDate;
    const to = ctx.toDate;

    renderMeta([
      { label: 'الفرع', value: branch },
      { label: 'الفترة', value: ctx.periodText || '—' }
    ]);

    let data = [];
    let total = 0;
    let headers = [];
    let rowMapper = null;

    if (listType === 'sales') {
      data = (state.sales || []).filter(s => s.branch === branch && withinRange(s.date, from, to));
      headers = ['التاريخ', 'رقم الفاتورة', 'المبلغ', 'ملاحظات'];
      rowMapper = s => ({
        cells: [s.date, s.id, fmt.format(s.amount), s.notes || '']
      });
      total = data.reduce((a, s) => a + Number(s.amount||0), 0);
    } else if (listType === 'purchases') {
      data = (state.purchases || [])
        .filter(p => p.branch === branch && withinRange(p.date, from, to) && p.kind === 'invoice');
      headers = ['التاريخ', 'رقم الفاتورة', 'المورد', 'المبلغ', 'الدفع'];
      rowMapper = p => {
        const sup = (state.suppliers||[]).find(s => String(s.id) === String(p.supplierId));
        return {
          cells: [p.date, p.id, sup ? sup.name : '—', fmt.format(p.amount), p.paytype]
        };
      };
      total = data.reduce((a, p) => a + Number(p.amount||0), 0);
    } else if (listType === 'expenses') {
      data = (state.cashMoves || [])
        .filter(c => c.branch === branch && withinRange(c.date, from, to) && (c.type === 'operatingExpense' || c.type === 'Expense'));
      headers = ['التاريخ', 'البند', 'المبلغ', 'ملاحظات'];
      rowMapper = c => ({
        cells: [c.date, c.expenseCategory || 'مصروف', fmt.format(c.amount), c.notes || '']
      });
      total = data.reduce((a, c) => a + Number(c.amount||0), 0);
    }

    renderKPIs([
      { label: 'إجمالي المبلغ', value: fmt.format(total), color: 'green' },
      { label: 'عدد العمليات', value: data.length, color: 'orange' }
    ]);

    data.sort((a,b) => String(a.date).localeCompare(String(b.date)));
    const rows = data.map(rowMapper);
    renderTable('العمليات', headers, rows);
  }

  // --- Main Execution ---

  function buildReport() {
    const state = getState();
    setDir(state);
    const ctx = getContext();
    
    const title = ctx.reportName || ctx.title || 'Report';
    const titleEl = document.getElementById('report-title');
    if(titleEl) titleEl.textContent = title;
    const branchName = ctx.branchName || (ctx.branch === 'HOME' ? 'المنزل' : ctx.branch) || (state.currentBranch || '—');

    updateCoverPage();
    generateQR();

    // Routing
    if (ctx.type === 'supplier') {
      renderSupplierReport(ctx, state);
    } else if (ctx.type === 'invoice') {
      renderInvoice(ctx, state);
    } else if (ctx.type === 'sales-report') {
      renderSimpleList(ctx, state, 'sales');
    } else if (ctx.type === 'purch-report') {
      renderSimpleList(ctx, state, 'purchases');
    } else if (ctx.type === 'expenses-report') {
      renderSimpleList(ctx, state, 'expenses');
    } else if (ctx.type === 'all-branches') {
      renderAllBranches(ctx, state);
    } else if (ctx.type === 'profit-report') {
      renderMeta([{ label: 'الفرع', value: branchName }, { label: 'الفترة', value: ctx.periodText || '—' }]);
      renderGenericHTML(ctx.html || '');
    } else if (ctx.html) {
      renderMeta([{ label: 'الفرع', value: branchName }, { label: 'الفترة', value: ctx.periodText || '—' }]);
      renderGenericHTML(ctx.html);
    } else {
      renderMeta([{ label: 'الفرع', value: branchName }, { label: 'الفترة', value: ctx.periodText || '—' }]);
      renderGenericHTML('');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupButtons();
    buildReport();
  });
  function renderAllBranches(ctx, state){
    const ids = Array.isArray(ctx.branchIds) ? ctx.branchIds.filter(b=>b&&b!=='HOME') : (state.branches||[]).filter(b=>b!=='HOME');
    const from = ctx.fromDate || '';
    const to = ctx.toDate || '';
    let totalSales=0, totalPurchases=0, totalExpenses=0, totalTransfers=0, totalStock=0;
    ids.forEach(b=>{
      const sales = (state.sales||[]).filter(s=>s.branch===b && withinRange(s.date, from, to)).reduce((a,s)=>a+Number(s.amount||0),0);
      const purchases = (state.purchases||[]).filter(p=>p.branch===b && withinRange(p.date, from, to) && p.kind==='invoice').reduce((a,p)=>a+Number(p.amount||0),0);
      const expenses = (state.cashMoves||[]).filter(c=>c.branch===b && withinRange(c.date, from, to) && (c.type==='operatingExpense'||c.type==='Expense')).reduce((a,c)=>a+Number(c.amount||0),0);
      const ext = (state.cashMoves||[]).filter(c=>c.branch===b && withinRange(c.date, from, to) && c.type==='transferToHome').reduce((a,c)=>a+Number(c.amount||0),0);
      totalSales+=sales; totalPurchases+=purchases; totalExpenses+=expenses; totalTransfers+=ext;
    });
    const gross = totalSales - totalPurchases;
    const net = gross - totalExpenses;
    const remaining = net - totalTransfers;
    renderMeta([{label:'الفروع',value: ctx.branch==='ALL'?'جميع الفروع':(ctx.branch||'—')},{label:'الفترة',value: ctx.periodText||'—'}]);
    renderKPIs([
      {label:'إجمالي المبيعات', value: fmt.format(totalSales), color:'green'},
      {label:'إجمالي المشتريات', value: fmt.format(totalPurchases), color:'orange'},
      {label:'إجمالي المصروفات', value: fmt.format(totalExpenses), color:'orange'},
      {label:'صافي الربح', value: fmt.format(net), color:'green'}
    ],[
      {label:'التحويلات للخارج', value: fmt.format(totalTransfers)},
      {label:'الربح المتبقي', value: fmt.format(remaining)}
    ]);
    const supp = aggregateSuppliers(state, ids, from, to);
    const rows = supp.map(r=>({
      cells:[r.supplierName, r.openingBalance.toFixed(2), r.purchases.toFixed(2), r.payments.toFixed(2), r.returns.toFixed(2), r.remaining.toFixed(2)],
      redIndex:5
    }));
    renderTable('ملخص الموردين (جميع الفروع)', ['اسم المورد','أول المدة','مشتريات الفترة','تسديدات الفترة','مرتجعات الفترة','الرصيد المتبقي'], rows);
  }
  function aggregateSuppliers(state, branchIds, fromDate, toDate){
    const branches = Array.isArray(branchIds)?branchIds:[branchIds];
    const bs = branches.filter(b=>b&&b!=='HOME');
    const suppliers = (state.suppliers||[]).filter(s=>bs.includes(String(s.branchId||'').trim()));
    const purchases = (state.purchases||[]).filter(p=>bs.includes(String(p.branch||'').trim()));
    const payments = (state.cashMoves||[]).filter(c=>bs.includes(String(c.branch||'').trim()) && (c.type==='supplierPayment'||c.type==='SupplierPayment'));
    const f = fromDate||''; const t = toDate||'';
    const map = new Map();
    suppliers.forEach(s=>{
      const key = String(s.name||'').toLowerCase().trim();
      if(!map.has(key)) map.set(key,{supplierName:s.name||'—',openingBalance:0,purchases:0,payments:0,returns:0,remaining:0});
      const agg = map.get(key);
      const prevPurch = purchases.filter(p=>String(p.supplierId||'')===String(s.id) && String(p.branch||'').trim()===String(s.branchId||'').trim() && (!f || String(p.date)<f));
      const prevNet = prevPurch.reduce((a,p)=>a + (p.kind==='invoice'?Number(p.amount||0):-Number(p.amount||0)),0);
      const prevPay = payments.filter(c=>String(c.supplierId||'')===String(s.id) && String(c.branch||'').trim()===String(s.branchId||'').trim() && (!f || String(c.date)<f)).reduce((a,c)=>a+Number(c.amount||0),0);
      const opening = Number(s.opening||0) + prevNet - prevPay;
      const purIn = purchases.filter(p=>String(p.supplierId||'')===String(s.id) && String(p.branch||'').trim()===String(s.branchId||'').trim() && p.kind==='invoice' && withinRange(p.date,f,t)).reduce((a,p)=>a+Number(p.amount||0),0);
      const retIn = purchases.filter(p=>String(p.supplierId||'')===String(s.id) && String(p.branch||'').trim()===String(s.branchId||'').trim() && p.kind==='return' && withinRange(p.date,f,t)).reduce((a,p)=>a+Number(p.amount||0),0);
      const payIn = payments.filter(c=>String(c.supplierId||'')===String(s.id) && String(c.branch||'').trim()===String(s.branchId||'').trim() && withinRange(c.date,f,t)).reduce((a,c)=>a+Number(c.amount||0),0);
      const rem = opening + purIn - payIn - retIn;
      agg.openingBalance += opening; agg.purchases += purIn; agg.payments += payIn; agg.returns += retIn; agg.remaining += rem;
    });
    return Array.from(map.values()).sort((a,b)=>String(a.supplierName||'').localeCompare(String(b.supplierName||'')));
  }
})();
