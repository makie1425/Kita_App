const COLORS = {

  brand:"#1747e8", brandDark:"#1236b8", brandBg:"#eaf0ff",
  bg:"#f7f9fc", surface:"#ffffff", border:"#e4e7ec",
  text:"#172033", textSoft:"#667085", textMuted:"#667085",
  green:"#16a34a", greenBg:"#e8f8ee",
  amber:"#92620a", amberBg:"#fdf3dc",
  red:"#dc2626", redBg:"#fdeaea",
  blue:"#2563eb", blueBg:"#eaf1ff",
  purple:"#1236b8", purpleBg:"#eaf0ff",
};

const mojibakeReplacements = [
  ["🔍 ", ""], ["🔒 ", ""], ["⟳ ", ""], ["📷 ", ""], ["🖨 ", ""], ["⏳ ", ""], ["🎉 ", ""], ["📉 ", ""], ["🗂 ", ""], ["⛔ ", ""]
];
function cleanMojibake(value) {
  if (typeof value !== "string") return value;
  return mojibakeReplacements.reduce((text, [broken, clean]) => text.split(broken).join(clean), value);
}
const originalCreateElement = React.createElement;
function actionTone(label) {
  const text=String(label||"").trim().replace(/^[+←\s]+/,"");
  if (/^(cancel|close|back)$/i.test(text)) return "outline";
  if (/^(cancel|deactivate|inactive|delete|remove|reject|decline|void|log out|flag|move to archive|archive$)\b/i.test(text)) return "red";
  if (/^(edit|view|print|download|export|refresh|refreshing|retry|load more|look up|back|next|previous|clear|reset|copy|switch)\b/i.test(text)) return "outline";
  if (/^(activate|active|approve|confirm|save|saving|create|add|submit|receive|restore|apply|mark all|posting|loading|search|run backup|creating|start|charge|purchase|register|request|sign in|signing|verify|verifying)\b/i.test(text)) return "blue";
  return null;
}
React.createElement = (type, props, ...children) => {
  let cleanProps = props && typeof props === "object" ? Object.fromEntries(
    Object.entries(props).map(([key, value]) => [key, cleanMojibake(value)])
  ) : props;
  if (type === "button") {
    const label=children.flat(Infinity).filter(value=>typeof value==="string"||typeof value==="number").map(cleanMojibake).join(" ");
    const classes=cleanProps?.className||"";
    const explicitDanger=classes.includes("kita-button--danger")||cleanProps?.style?.color===COLORS.red||cleanProps?.style?.background===COLORS.red;
    const tone=cleanProps?.['data-action-tone']||(explicitDanger?"red":actionTone(label))||(classes.includes("kita-button")?"blue":null);
    if(tone)cleanProps={...cleanProps,'data-action-tone':tone};
  }
  // Shared presentation hooks for the existing screen builders; event props stay intact.
  if (typeof type === "string" && cleanProps?.style) {
    const style=cleanProps.style, classes=[cleanProps.className||""];
    if(style.display==="grid") classes.push("kita-grid");
    if(style.flex===1 && style.overflowY==="auto") classes.push("dialog-scroll");
    if(style.display==="flex" && style.flexDirection!=="column") classes.push("kita-flex-row");
    if(style.position==="fixed" && style.inset===0 && style.background) classes.push("kita-modal-overlay");
    cleanProps={...cleanProps,className:classes.filter(Boolean).join(" ")};
  }
  // Give legacy screens a shared action row without changing their handlers.
  let presentationChildren=children.map(cleanMojibake);
  if(['div','section','form','td'].includes(type)&&!['flex','grid'].includes(cleanProps?.style?.display)&&!/(action|toolbar|pagination|grid)/.test(cleanProps?.className||'')){
    const items=presentationChildren.flat(Infinity),grouped=[];let actions=[];
    const flush=()=>{if(actions.length>1)grouped.push(originalCreateElement('div',{key:'actions-'+grouped.length,className:'action-group'},...actions));else grouped.push(...actions);actions=[];};
    for(const item of items){if(item&&(item.type==='button'||(item.type==='a'&&item.props?.className?.includes('kita-button'))))actions.push(item);else{flush();grouped.push(item);}}
    flush();presentationChildren=grouped;
  }
  return originalCreateElement(type, cleanProps, ...presentationChildren);
};
function auditFields(value, products = []) {
  const fields = new Map();
  const hidden = /^(password.*|.*token|.*hash|submissionKey|idempotencyKey|revision|receivingVersion|requestedById|requestedByRole|approvedById|approvedByRole)$/i;
  const labels = {id:"ID",poId:"PO No.",receiptId:"Receiving No.",productId:"Product ID",qty:"Quantity",confirmedQty:"Approved quantity",editedQty:"Edited quantity",refundLimit:"Refund limit",unitCost:"Unit Cost",dateCreated:"Date created",requested_at:"Requested at",approved_at:"Approved at"};
  const label = key => labels[key] || (key.replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/_/g," ").replace(/^./,c=>c.toUpperCase()));
  const visit = (raw, path = [], titles = []) => {
    let item = raw;
    if(typeof item === "string" && /^[\[{]/.test(item.trim())) {
      try { item = JSON.parse(item); } catch { item = "Details unavailable"; }
    }
    if(Array.isArray(item)) {
      if(!item.length) fields.set(path.join("."),{label:titles.join(" / "),value:"No items"});
      item.forEach((entry,index)=>visit(entry,[...path,String(index)],[...titles,"Item "+(index+1)]));
    } else if(item && typeof item === "object") {
      Object.entries(item).forEach(([key,entry])=>{
        if(!hidden.test(key)) visit(entry,[...path,key],[...titles,label(key)]);
      });
    } else {
      let text = item == null || item === "" ? "Not set" : typeof item === "boolean" ? (item?"Yes":"No") : String(item);
      if(path[path.length-1] === "productId" && item != null) {
        const product=products.find(p=>String(p.id)===String(item));
        text=product?product.name+" (#"+item+")":"Product #"+item;
      }
      fields.set(path.join("."),{label:titles.join(" / ") || "Status / value",value:text});
    }
  };
  visit(value);
  return fields;
}
function auditChanges(before, after, products) {
  const previous=auditFields(before,products), next=auditFields(after,products);
  const changes=[...new Set([...previous.keys(),...next.keys()])].map(key=>({
    key,label:(next.get(key)||previous.get(key)).label,
    before:previous.get(key)?.value||"Not set",after:next.get(key)?.value||"Not set",
  })).filter(change=>change.before!==change.after);
  if(!changes.length) return React.createElement("span",{className:"helper-text"},"No displayable changes recorded.");
  return React.createElement("dl",{className:"audit-changes"},changes.map(change=>React.createElement("div",{key:change.key,className:"audit-change"},[
    React.createElement("dt",{key:"field"},change.label),
    React.createElement("dd",{key:"values"},[
      React.createElement("div",{key:"before"},[React.createElement("span",{className:"audit-value-label"},"Before"),statusValue(change.before)]),
      React.createElement("div",{key:"after"},[React.createElement("span",{className:"audit-value-label"},"After"),statusValue(change.after)]),
    ]),
  ])));
}
function statusStyle(status) {
  const s = String(status||"").toLowerCase().replace(/[_-]+/g," ");
  if (/\b(rejected|disapproved|failed|overdue|blocked|quarantine|discrepancy|damaged|declined|void|voided|expired|timeout)\b|timed out|out of stock|written off/.test(s)) return {bg:COLORS.redBg,fg:"#b91c1c"};
  if (/\b(cancelled|canceled|closed|inactive|ended)\b/.test(s)) return {bg:"#eef0f4",fg:COLORS.textSoft};
  if (/\b(partial|partially)\b/.test(s)&&!/refund/.test(s)) return {bg:COLORS.blueBg,fg:"#1d4ed8"};
  if (/\b(released|release|refunded|refund|reversed)\b/.test(s)) return {bg:COLORS.blueBg,fg:"#1d4ed8"};
  if (/low stock|\b(pending|unpaid|draft|scheduled|partial|partially|processing|awaiting|waiting|reserved|reservation|outstanding)\b|proceed to purchase|subject to reorder|not paid/.test(s)) return {bg:COLORS.amberBg,fg:COLORS.amber};
  if (/\b(active|approved|paid|delivered|resolved|closed|full|completed|confirmed|checkout)\b|fully received|inventory updated|\bin stock\b/.test(s)) return {bg:COLORS.greenBg,fg:"#15803d"};
  if (/\b(unused|informational|system|auto|forwarded)\b/.test(s)) return {bg:COLORS.blueBg,fg:"#1d4ed8"};
  return {bg:"#eef0f4",fg:COLORS.textSoft};
}
function statusValue(value) {
  return /^(pending payment|paid|unpaid|cancelled|canceled|active|inactive|partially refunded|refunded|voided|failed|expired|payment reserved|payment reservation|payment reservation released|payment confirmed)$/i.test(String(value))?badge(value):value;
}

const PRODUCT_MEASUREMENT_UNITS={"Weight": {"mg": "mg (Milligram)", "g": "g (Gram)", "kg": "kg (Kilogram)", "tonne": "t (Metric tonne)", "oz": "oz (Ounce · weight)", "lb": "lb (Pound)"}, "Volume": {"mL": "mL (Milliliter)", "cL": "cL (Centiliter)", "dL": "dL (Deciliter)", "Liter": "L (Liter)", "kL": "kL (Kiloliter)", "US fl oz": "fl oz (US fluid ounce)", "US pint": "pt (US pint)", "US quart": "qt (US quart)", "US gallon": "gal (US gallon)", "Imp gallon": "gal (Imperial gallon)", "cm3": "cm³ (Cubic centimeter)", "m3": "m³ (Cubic meter)"}, "Length": {"mm": "mm (Millimeter)", "cm": "cm (Centimeter)", "m": "m (Meter)", "km": "km (Kilometer)", "in": "in (Inch)", "ft": "ft (Foot)", "yd": "yd (Yard)"}, "Area": {"cm2": "cm² (Square centimeter)", "m2": "m² (Square meter)", "in2": "in² (Square inch)", "ft2": "ft² (Square foot)"}, "Count": {"Piece": "Piece", "Pair": "Pair", "Dozen": "Dozen", "Sheet": "Sheet", "Serving": "Serving", "Tablet": "Tablet", "Capsule": "Capsule"}};
function peso(n){ n=Number(n)||0; return (n<=-0.005?"-₱":"₱")+Math.abs(n).toLocaleString("en-PH",{minimumFractionDigits:2,maximumFractionDigits:2}); }
function statusLabel(status){return ({"Pending Approval":"Pending","Proceed to Purchase":"Under Review","Declined":"Rejected","Disapproved":"Rejected","Canceled":"Cancelled","Nearly expired":"Near Expiry","Unused":"Completed"})[status]||status;}
function isGeneratedReference(value){return /^REF-[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i.test(String(value||''));}
function receivedReplacement(data,orderId,receipt){
  if((receipt.lines||[]).some(l=>/replacement|substitut|follow-up for [^.;]*damaged/i.test(l.conditionText||'')))return true;
  const stock=((data&&data.stockReceipts)||[]).find(s=>(s.receipts||[]).some(x=>String(x.receiptId)===String(receipt.id)));
  return ((stock&&stock.summary)||[]).some(e=>e.type==='damaged'&&String(e.poId)===String(orderId)&&Number(e.accepted)>0);
}
function clearFieldError(el){
  if(!el?.removeAttribute||!el.hasAttribute('data-invalid-field'))return;
  el.removeAttribute('aria-invalid');el.removeAttribute('data-invalid-field');
  (el.closest('.field-group,label')||el.parentElement)?.removeAttribute('data-error');
}
// checks: [[field name, message or falsy]]. Marks every failing field and focuses the first one.
function markFields(checks){
  if(typeof document==='undefined')return;
  let first=null;
  checks.forEach(([name,message])=>{
    const el=document.querySelector('[data-field="'+name+'"]');if(!el)return;
    clearFieldError(el);if(!message)return;
    el.setAttribute('aria-invalid','true');el.setAttribute('data-invalid-field','');
    (el.closest('.field-group,label')||el.parentElement).setAttribute('data-error',message);
    first=first||el;
  });
  first?.focus();
}
if(typeof document!=='undefined')['input','change'].forEach(type=>document.addEventListener?.(type,e=>clearFieldError(e.target),true));
// Manager PIN box with a show/hide eye. A span, not a button, so shared button styles leave it alone.
function PinInput({style,...props}){
  const h=React.createElement,[shown,setShown]=React.useState(false),{marginBottom,...inputStyle}=style||{};
  const eye=slashed=>h('svg',{key:slashed?'off':'on',className:slashed?'eye-closed':'eye-open',viewBox:'0 0 24 24','aria-hidden':'true'},[
    h('path',{key:'e',d:'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z'}),h('circle',{key:'c',cx:12,cy:12,r:3}),slashed?h('path',{key:'s',d:'M4 4l16 16'}):null]);
  const toggle=e=>{e.preventDefault();setShown(value=>!value);};
  const maskable=typeof CSS!=='undefined'&&!!CSS.supports?.('-webkit-text-security','disc');
  return h('span',{className:'password-field pin-field',style:marginBottom===undefined?undefined:{marginBottom}},
    // A masked text box is not a password to the browser, so it never offers to save or fill the PIN.
    h('input',{...props,type:shown||maskable?'text':'password',className:maskable&&!shown?'pin-masked':undefined,
      autoComplete:maskable?'off':'new-password','data-lpignore':'true','data-1p-ignore':'true',style:style?inputStyle:undefined}),
    h('span',{className:'password-toggle',role:'button',tabIndex:0,'aria-label':shown?'Hide PIN':'Show PIN','aria-pressed':shown?'true':'false',onClick:toggle,
      onKeyDown:e=>{if(e.key==='Enter'||e.key===' ')toggle(e);}},eye(false),eye(true)));
}
// Product name plus only the brand and size the name does not already say.
function lookupLabel(name,brand,size,unit){
  const plain=v=>String(v||'').toLowerCase().replace(/\s+/g,''),has=plain(name);
  const amount=size?Number(size)||size:'',measure=[amount,unit].filter(Boolean).join(' ');
  return [name,brand&&!has.includes(plain(brand))?brand:null,measure&&!has.includes(plain(measure))?measure:null].filter(Boolean).join(' ');
}
function transactionNo(t){return t?.transactionNumber||t?.uuid||'';}
function supplierLotLabel(value){return /^LOT-[0-9A-F]{28}$/i.test(String(value||''))?'Assigned automatically':(value||'Not recorded');}
function transactionStatus(t){return (t.status==='Closed'&&t.closedAs)||t.status;}
// Cashier-facing status: a refund for damaged or expired goods is shown as what happened to the goods.
function shiftStatus(t){
  const s=transactionStatus(t);
  if(s==='Refunded'||s==='Partially Refunded')return t.refundReason==='Damaged'?'Written off':t.refundReason==='Expired'?'Expired':s;
  return s==='Unused'||s==='Paid'?'Completed':s;
}
function shiftStatusGroup(t){const s=shiftStatus(t);return s==='Partially Refunded'?'Refunded':s;}
function countLabel(n,word){return n+' '+word+(Number(n)===1?'':'s');}
function stockReceiptNo(data,receiptId){return ((data&&data.stockReceipts)||[]).find(s=>(s.receipts||[]).some(x=>String(x.receiptId)===String(receiptId)))?.id||'';}
function purchaseStatusGroup(status){const label=statusLabel(status);return label==='Approved'?'Approved / Waiting for Delivery':label;}
function auditActionLabel(action){
  const text=String(action||''),known={'POST otp/request':'Requested a login code','POST otp/verify':'Signed in (login code verified)','POST login':'Entered email and password','POST logout':'Signed out',
    'GET api/backups/{id}/download':'Downloaded a database backup','POST api/backups':'Created a database backup','PATCH api/backups/settings':'Changed backup settings','PATCH api/role-permissions':'Changed role permissions',
    'POST api/accounts':'Created an account','PATCH api/accounts/{role}/{id}':'Updated an account','POST api/accounts/{role}/{id}/resend-setup':'Resent account setup email','POST api/accounts/{role}/{id}/send-reset':'Sent a password reset email',
    'PATCH api/super-admin/errors/{id}':'Updated a system error status','POST api/workspaces/select':'Switched store'};
  if(known[text])return known[text];
  const match=text.match(/^(POST|PUT|PATCH|DELETE) (?:api\/)?(.+)$/);
  if(!match)return text;
  const verb={POST:'Saved',PUT:'Updated',PATCH:'Updated',DELETE:'Deleted'}[match[1]];
  return verb+': '+match[2].split('/').filter(part=>!/^(\{.*\}|\d+)$/.test(part)).join(' ').replace(/[-_]/g,' ');
}
// Severity says how much a row needs attention; Result says whether the action went through. System errors are High,
// blocked attempts are Medium, and successful account or permission changes are High because they change who can do what.
function auditSeverity(action,status){
  const text=String(action||'');
  if(status>=500)return 'High';
  if(status>=400)return 'Medium';
  if(/^(POST|PUT|PATCH|DELETE) api\/(accounts|role-permissions)/.test(text))return 'High';
  return /api\/backups(?!\/settings)/.test(text)?'Medium':'Low';
}
function badge(status){ const c=statusStyle(status); return React.createElement("span",{className:"status-badge",style:{background:c.bg,color:c.fg,fontSize:11,fontWeight:700,padding:"3px 10px",borderRadius:20,display:"inline-block",whiteSpace:"nowrap"}},statusLabel(status)); }
function card(children, style){ return React.createElement("div",{className:"kita-card",style:Object.assign({background:COLORS.surface,border:"1px solid "+COLORS.border,borderRadius:12,padding:18},style||{})},children); }
function sectionTitle(t, sub){ return React.createElement("div",{className:"section-heading",style:{marginBottom:16}},[React.createElement("h1",{key:"t",style:{fontSize:24,fontWeight:800,margin:0,letterSpacing:-0.7}},t), sub?React.createElement("div",{key:"s",style:{fontSize:13,color:COLORS.textSoft,marginTop:2}},sub):null]); }
function moduleTitle(title, subtitle){
  return React.createElement('div',{className:'module-page-heading'+(subtitle?' has-subtitle':'')},[
    React.createElement('h1',null,title),subtitle?React.createElement('div',null,subtitle):null
  ]);
}
// A synchronized native scrollbar stays within its table while sticking to the viewport.
function stickyTable(content){
  let cleanup;
  const ref=frame=>{
    if(cleanup){cleanup();cleanup=null;}
    if(!frame)return;
    const viewport=frame.firstElementChild,rail=frame.lastElementChild,spacer=rail.firstElementChild;
    const syncFromTable=()=>{if(rail.scrollLeft!==viewport.scrollLeft)rail.scrollLeft=viewport.scrollLeft;};
    const syncFromRail=()=>{if(viewport.scrollLeft!==rail.scrollLeft)viewport.scrollLeft=rail.scrollLeft;};
    const measure=()=>{
      const overflow=viewport.scrollWidth>viewport.clientWidth+1;
      rail.hidden=!overflow;
      spacer.style.width=(viewport.scrollWidth+rail.clientWidth-viewport.clientWidth)+'px';
      syncFromTable();
    };
    viewport.addEventListener('scroll',syncFromTable,{passive:true});
    rail.addEventListener('scroll',syncFromRail,{passive:true});
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    observer?.observe(viewport);
    if(viewport.firstElementChild)observer?.observe(viewport.firstElementChild);
    window.addEventListener('resize',measure);
    measure();
    cleanup=()=>{observer?.disconnect();window.removeEventListener('resize',measure);viewport.removeEventListener('scroll',syncFromTable);rail.removeEventListener('scroll',syncFromRail);};
  };
  return React.createElement('div',{className:'sticky-table-frame',ref},[
    content,
    React.createElement('div',{className:'sticky-table-scrollbar',hidden:true,tabIndex:0,role:'region','aria-label':'Scroll table horizontally'},React.createElement('div',{className:'sticky-table-scrollbar-width','aria-hidden':true})),
  ]);
}
function table(headers, rows, emptyMessage="No records yet."){ return stickyTable(React.createElement("div",{className:"table-scroll",tabIndex:0,role:"region","aria-label":headers.filter(h=>typeof h==="string"&&h).join(", "),style:{"--table-min-width":Math.max(540,headers.length*110)+"px",overflowX:"auto",border:"1px solid "+COLORS.border,borderRadius:10}}, React.createElement("table",{style:{width:"100%",borderCollapse:"collapse",fontSize:13}},[
  React.createElement("thead",{key:"h"},React.createElement("tr",null, headers.map((hd,i)=>React.createElement("th",{key:i,style:{position:"sticky",top:0,background:"#f8faff",textAlign:"left",padding:"10px 14px",fontSize:11,fontWeight:700,color:COLORS.textMuted,letterSpacing:0.4,borderBottom:"1px solid "+COLORS.border}},hd)))),
  React.createElement("tbody",{key:"b"},rows.length?rows:React.createElement("tr",null,React.createElement("td",{colSpan:headers.length,style:{padding:20,textAlign:"center",color:COLORS.textMuted,fontSize:13}},emptyMessage))),
]))); }
function td(children, style){ return React.createElement("td",{style:Object.assign({padding:"10px 14px",borderBottom:"1px solid #eef1f6"},style||{})},children); }
function tr(children,key){ return React.createElement("tr",{key},children); }
function uiIcon(name){
  const paths={grid:"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",box:"M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",cart:"M3 3h2l3 12h10l3-8H6 M9 20h.01 M18 20h.01",users:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4",file:"M14 2H5v20h14V7z M14 2v6h5 M8 12h8 M8 16h6",chart:"M4 3v17h17 M8 15v-4 M13 15V7 M18 15V4",shield:"M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6",tag:"M3 3h8l10 10-8 8L3 11z M7 7h.01",search:"M21 21l-5-5 M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14",clock:"M12 8v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18"};
  Object.assign(paths,{
    clipboard:'M9 3H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3 M9 2h6v4H9z M8 11h8 M8 15h8 M8 19h5',
    clipboardCheck:'M9 3H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3 M9 2h6v4H9z M8 14l3 3 5-6',
    clipboardX:'M9 3H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3 M9 2h6v4H9z M9 11l6 6 M15 11l-6 6',
    filePlus:'M14 2H5v20h14V7z M14 2v6h5 M8 14h8 M12 10v8',
    receiving:'M3 8l9-4 9 4v12H3z M3 8l9 4 9-4 M12 12v8 M12 1v7 M9 5l3 3 3-3',
    building:'M4 22V5l8-3 8 3v17 M2 22h20 M8 7h2 M14 7h2 M8 11h2 M14 11h2 M8 15h2 M14 15h2 M10 22v-4h4v4',
    wallet:'M3 6V4h16v4 M3 6v14h18V8H5a2 2 0 0 1-2-2 M21 12h-6v4h6 M17 14h.01',
    receipt:'M5 2l2 2 2-2 3 2 3-2 2 2 2-2v20l-2-2-2 2-3-2-3 2-2-2-2 2z M8 8h8 M8 12h8 M8 16h5',
    refund:'M8 3H3v5 M3 3l5 5 M4 13a8 8 0 1 0 8-9 M9 12h6 M9 16h4',
    barcode:'M3 3v18 M6 3v18 M10 3v18 M12 3v18 M16 3v18 M19 3v18 M21 3v18',
    archive:'M3 3h18v5H3z M5 8v13h14V8 M10 12h4',
    report:'M14 2H5v20h14V7z M14 2v6h5 M8 18v-4 M12 18v-7 M16 18v-5',
    bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
    database:'M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0 M3 6v12c0 5 18 5 18 0V6 M3 12c0 5 18 5 18 0',
    activity:'M3 12h4l3-8 4 16 3-8h4'
  });
  return React.createElement("svg",{className:"ui-icon",width:20,height:20,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.7,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true,focusable:false},React.createElement("path",{d:paths[name]||paths.file}));
}
function navigationIcon(key){
  const icons={
    pos:'cart',refunds:'refund',shift:'receipt',
    mgrDashboard:'grid',cashDashboard:'grid',admDashboard:'grid',saDashboard:'grid',
    mgrRequest:'filePlus',mgrRequestView:'clipboard',admPurchasedOrders:'clipboard',
    admForwarded:'clipboardCheck',admDisapproved:'clipboardX',purchaseOrders:'file',
    mgrPO:'receiving',admReceivingApprovals:'receiving',
    supplierAccounts:'wallet',mgrSupplier:'building',admSuppliers:'building',mgrPurchaseHistory:'receipt',
    mgrInventory:'box',mgrCategories:'tag',mgrRegistration:'barcode',archive:'archive',
    admReports:'report',auditLog:'activity',mgrCashiers:'users',admManagers:'users',saAdmins:'users',
    mgrPromotions:'tag',admInventoryApprovals:'clipboardCheck',admNotifications:'bell',
    saRoles:'shield',saBackup:'database',saAudit:'activity'
  };
  return uiIcon(icons[key]||'file');
}
function kpi(label, value, sub, color, tooltip){
  return React.createElement("div",{className:"kita-card kpi-card"},[
    React.createElement("div",{key:"head",className:"kpi-heading"},[
      React.createElement("span",{key:"label"},label),
      React.createElement("span",{key:"icon",className:"kpi-icon"},uiIcon(/stock|inventory|product/i.test(label)?"box":/sales|value|revenue/i.test(label)?"chart":"file")),
    ]),
    React.createElement("div",{key:"value",className:"kpi-value",style:{color:color||COLORS.text}},value),
    sub?React.createElement("div",{key:"sub",className:"kpi-note"},sub):null,
    tooltip?React.createElement("div",{key:"tip",className:"kpi-note"},tooltip):null,
  ]);
}
// Match word beginnings: "b" finds "Bread" and "Whole Bread", never "Cabbage".
function searchMatches(value,query){
  const words=String(value??'').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  const terms=String(query??'').trim().toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  return terms.every(term=>words.some(word=>word.startsWith(term)));
}
function recordText(node){
  if(node==null||typeof node==="boolean")return "";
  if(typeof node==="string"||typeof node==="number")return String(node);
  if(Array.isArray(node))return node.map(recordText).join(" ");
  if(["button","input","select","svg"].includes(node.type))return "";
  return recordText(node.props?.children??node.children);
}
function rankedSales(rows, onPromo){
  const maximum=Math.max(1,...rows.map(row=>row.rev));
  return rows.length?React.createElement("div",{className:"sales-ranking"},rows.map((row,index)=>React.createElement("div",{key:row.p.id,className:"sales-rank"},[
    React.createElement("div",{key:"label",className:"sales-rank-label"},[React.createElement("span",{key:"name"},`${index+1}. ${row.p.name}`),React.createElement("strong",{key:"value"},peso(row.rev))]),
    React.createElement("div",{key:"bar",className:"sales-bar","aria-hidden":true},React.createElement("span",{style:{width:(row.rev/maximum*100)+"%"}})),
    onPromo?btn("Create Promotion",onPromo(row.p.id)):null,
  ]))):React.createElement("div",{className:"record-empty"},"No sales recorded for these products yet.");
}
function dashboardSales(data, period, selectedDate){
  const anchor=selectedDate||data.BUSINESS_DATE;
  const start=new Date(anchor+"T00:00:00Z");
  if(!Number.isFinite(start.getTime())) return {rows:[],series:[],total:0,units:0,range:"Business date unavailable"};
  if(period==="weekly") start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
  if(period==="monthly") start.setUTCDate(1);
  if(period==="yearly") start.setUTCMonth(0,1);
  const end=new Date(start);
  if(period==="yearly") end.setUTCFullYear(end.getUTCFullYear()+1);
  else if(period==="monthly") end.setUTCMonth(end.getUTCMonth()+1);
  else end.setUTCDate(end.getUTCDate()+(period==="weekly"?7:1));
  const from=start.toISOString().slice(0,10), until=end.toISOString().slice(0,10);
  const rows=(data.SALES_LOG||[]).filter(row=>row.date>=from&&row.date<until);
  const series=[];
  const cursor=new Date(start);
  while(cursor<end){
    const date=cursor.toISOString().slice(0,10);
    const key=period==="daily"?String(cursor.getUTCHours()):period==="yearly"?date.slice(0,7):date;
    const label=period==="daily"?key.padStart(2,"0")+":00":period==="yearly"?cursor.toLocaleString("en-PH",{month:"short",timeZone:"UTC"}):date.slice(5);
    series.push({key,label,value:0});
    if(period==="daily") cursor.setUTCHours(cursor.getUTCHours()+1);
    else if(period==="yearly") cursor.setUTCMonth(cursor.getUTCMonth()+1);
    else cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  const buckets=new Map(series.map(point=>[point.key,point]));
  rows.forEach(row=>{
    const key=period==="daily"?String(Number(row.hour)):period==="yearly"?row.date.slice(0,7):row.date;
    if(buckets.has(key)) buckets.get(key).value+=Number(row.amount);
  });
  end.setUTCDate(end.getUTCDate()-1);
  const to=end.toISOString().slice(0,10);
  return {rows,series,total:rows.reduce((sum,row)=>sum+Number(row.amount),0),units:rows.reduce((sum,row)=>sum+Number(row.qty),0),range:from===to?from:from+" to "+to};
}
function dashboardRangeLabel(range){
  const day=value=>new Date(value+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
  const parts=String(range).split(" to ");
  if(!parts.every(part=>/^\d{4}-\d{2}-\d{2}$/.test(part)))return range;
  return parts.map(day).join(" – ");
}
function salesHistoryChart(sales,period,businessDate){
  const h=React.createElement, points=sales.series;
  const peak=Math.max(1,...points.map(point=>point.value));
  const minimum=Math.min(0,...points.map(point=>point.value));
  // Round the top of the axis so the gridlines land on readable amounts.
  const rough=(peak-minimum)/4, power=Math.pow(10,Math.floor(Math.log10(rough)));
  const step=[1,2,2.5,5,10].find(n=>n*power>=rough)*power;
  const maximum=minimum+step*4;
  const current=String(businessDate||"").slice(0,period==="yearly"?7:10);
  const unfinished=period!=="daily"&&points.some(point=>point.key===current);
  const x=i=>110+i*650/Math.max(1,points.length-1), y=value=>335-(value-minimum)/(maximum-minimum)*300;
  const interval=period==="yearly"?1:Math.max(1,Math.ceil(points.length/8));
  const unit=period==="daily"?"Hour":period==="yearly"?"Month":"Date (MM-DD)";
  return card([
    h("div",{className:"dashboard-panel-heading"},[h("h2",{key:"title",className:"panel-title"},"Sales History"),h("span",{className:"dashboard-period-badge"},period+" breakdown")]),
    h("p",{key:"range",className:"helper-text"},"Sales (₱) • "+dashboardRangeLabel(sales.range)+(unfinished?" • "+(period==="yearly"?"This month":"Today")+" is not yet complete":"")),
    !sales.rows.length?h("p",{key:"empty",role:"status"},"No sales recorded for this period."):null,
    points.length?h("div",{key:"chart",className:"sales-history-scroll"},h("svg",{viewBox:"0 0 800 395",className:"sales-history-chart",role:"img","aria-label":"Sales history line graph, "+sales.range},[
      h("title",{key:"title"},"Sales (₱) by "+unit.toLowerCase()),
      ...Array.from({length:5},(_,i)=>{const value=minimum+(maximum-minimum)*i/4;return h("g",{key:"grid"+i},[
        h("line",{x1:110,x2:760,y1:y(value),y2:y(value),stroke:"#e4e7ec"}),
        h("text",{x:100,y:y(value)+4,textAnchor:"end",fontSize:11,fill:COLORS.textSoft},value.toLocaleString("en-PH",{maximumFractionDigits:2})),
      ]);}),
      h("polygon",{key:"area",points:x(0)+","+y(0)+" "+points.map((point,i)=>x(i)+","+y(point.value)).join(" ")+" "+x(points.length-1)+","+y(0),fill:"#2864f514"}),
      h("polyline",{key:"line",points:points.map((point,i)=>x(i)+","+y(point.value)).join(" "),fill:"none",stroke:COLORS.brand,strokeWidth:3,strokeLinejoin:"round"}),
      ...points.map((point,i)=>h("circle",{key:point.key,cx:x(i),cy:y(point.value),r:4,fill:COLORS.brand},h("title",null,point.label+": ₱"+point.value.toFixed(2)))),
      ...points.filter((point,i)=>i%interval===0||i===points.length-1).map(point=>h("text",{key:"label"+point.key,x:x(points.indexOf(point)),y:355,textAnchor:"middle",fontSize:11,fill:COLORS.textSoft},point.label)),
      h("text",{key:"axis",x:435,y:383,textAnchor:"middle",fontSize:12,fill:COLORS.textSoft},unit),
    ])):null,
    h("div",{className:"sales-peak"},"Peak: "+peso(Math.max(0,...points.map(p=>p.value)))),
    points.length?h("details",{key:"values"},[h("summary",null,"View Sales History Values"),table([unit,"Sales (₱)"],points.map(point=>tr([td(point.label),td(peso(point.value))],point.key)))]):null,
  ],{marginBottom:16});
}
const PRODUCT_STOCK_UNITS=["Piece","Pair","Set","Dozen","Pack","Packet","Pouch","Bag","Box","Case","Carton","Sack","Tray","Bottle","Can","Jar","Tub","Cup","Tube","Roll","Sheet","Bundle","Bunch","Bar","Stick","Sachet","Strip","Blister pack","Tablet","Capsule","Vial","Ampoule","Drum","Bucket","Pail","Crate","Pallet","Kg","g","Liter","mL","m"];
function btn(label,onClick,variant){ const styles={primary:{background:COLORS.brand,color:"#fff",border:"none"},ghost:{background:"#fff",color:COLORS.text,border:"1px solid "+COLORS.border},danger:{background:COLORS.redBg,color:COLORS.red,border:"1px solid #f5c6c6"},green:{background:COLORS.greenBg,color:COLORS.green,border:"1px solid #bfe8d3"},amber:{background:COLORS.amberBg,color:COLORS.amber,border:"1px solid #f3e0ac"}};
  return React.createElement("button",{type:"button",className:"kita-button kita-button--"+(variant||"ghost")+(/^Refresh/.test(String(label))?" refresh-action":""),onClick,style:Object.assign({padding:"8px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer"},styles[variant||"ghost"])},label); }
function loadingStatus(label){
  return React.createElement("span",{className:"loading-status",role:"status"},[
    React.createElement("span",{key:"spinner",className:"loading-spinner","aria-hidden":true}),
    React.createElement("span",{key:"label"},label)
  ]);
}
class Component extends DCLogic {
  state = {
    data: null,
    dashboardPeriod:"monthly", dashboardDate:"", cashierPeriod:"daily", cashierDate:"",
    authStep:"login", loginPending:false, loginUsername:"", loginPassword:"", otpCode:"", otpEmail:"", loginError:"", loginTries:0, loginLocked:false, pendingRole:null,
    role:null, screen:null, toasts:[], sidebarOpen:false,tableViews:{},
    barcodeInput:"", cart:[], scannerConnected:true, manualLookupOpen:false, manualSearch:"",
    seniorPwdOpen:false, seniorForm:{name:"",idNumber:"",type:"senior"}, seniorApplied:false, seniorInfo:null, employeeDiscount:false,
    overrideLine:null, overrideReason:"", overridePin:"",
    paymentMethod:"cash", ewalletProvider:"QR Ph", tendered:"", paymentState:"idle", reservationSeconds:45,
    commitOpen:false, lateWebhook:false, transactionResult:null,
    refundLookup:"", refundTxn:null, refundError:"", refundClass:"", refundSelectedLines:[],
    exchangeMode:false, exchangeReplacement:"",exchangeTendered:"", voidMode:false, voidPin:"", voidError:"",
    invTab:"table", supplierDetailId:null,
    newReqSupplier:"", newReqCart:[],
    repDateMode:"day", repDay:"", repMonth:"", repMonthFrom:"", repMonthTo:"", repDayFrom:"10", repDayTo:"27", repPaymentType:"all",
    itemPickerOpen:false, itemPickerSearch:"", itemPickerFilterCategory:"", itemPickerFilterSupplier:"", itemPickerChecked:{},
    itemRequestsLocal:null, purchaseOrdersLocal:null, receivingLocal:null, adjustmentsLocal:null,
    approvalNoteDraft:{}, rolesMatrix:null, notificationsLocal:null,
    newAdjForm:{productId:"",qtyChange:"",reason:"Shrinkage",comment:""},
    cashShift:null,cashShiftLoaded:false,cashShiftError:"",cashShiftPromptDismissed:false,openingCash:"",countedCash:"",differenceReason:"",cashDialog:null,cashTab:"drawer",cashMoveType:"added",cashMoveAmount:"",cashMoveReason:"",cashMoveManagerId:"",cashMovePin:"",cashCloseManagerId:"",cashClosePin:"",cashOpenManagerId:"",cashOpenPin:"",cashShiftHistory:[],
    cashierModalOpen:false, cashierModalMode:"add", cashierForm:{id:null,name:"",username:"",schedule:"",status:"Active"}, cashiersLocal:null,
    productsLocal:null, fieldVersionHistoryLocal:null, categoriesLocal:null, suppliersLocal:null,
    priceEditOpen:false, priceEditTarget:null, priceEditValue:"", priceEditReason:"", receivingPriceDrafts:{},
    addDamageOpen:false, addDamageForm:{productId:"",qty:""},
    categoryModalOpen:false, categoryForm:{name:"",status:"Active",classification:""}, categoryError:"",
    archiveTab:"items", archiveChecked:{}, archiveConfirmOpen:false,
    regUnitDialog:null,regUnitDraft:"",minimumStockProduct:null,regProductMode:"select", regProductName:"", regDescription:"", regNewStockUnit:"", regNewMeasurementUnit:"", purchaseSupplyCategory:"", regOtherProductName:"", regCategory:"", regSupplier:"", regScannedBarcode:"", regQuantity:"",
    regCostPrice:"", regUnitPrice:"", regRetailPrice:"", regBatch:"", regLot:"", regExpiry:"", regPurchaseUnit:"Piece", regStockUnit:"Piece", regConversionFactor:"1", regStatus:"Active", regVatClass:"VAT-Exempt",
    regSaved:false, regSku:"", regBarcode:"", regRegisteredQty:0, regPrintQty:1,
    generalTables:[],rolesData:null,rolesTab:'admin',rolesScope:'all',rolesError:"",rolesBusy:false,rolesRowError:{},pinResetOpen:false,pinResetSent:"",pinResetCode:"",pinResetNew:"",pinResetConfirm:"",pinResetBusy:false,promoSideTab:"near",promoTab:"create", promoPickerOpen:false, promoPickerSearch:"", promoPickerChecked:{},
    promoSelectedItems:[], promoStartDate:"", promoEndDate:"", promoType:"Near-Expiry", promoOccasionName:"", promoCategory:"", promoDiscountPct:"",
    invSelected:{}, catSelected:{},
    supMgrScreen:"list", supMgrSearch:"", supMgrSelected:{}, supMgrDetailId:null, supMgrModalOpen:false,
    supMgrForm:{id:null,name:"",address:"",contact:"",phone:"",email:"",category:"",status:"Active",notes:"",categories:[]},
    supMgrProductPickerOpen:false, supMgrProductSearch:"", supMgrProductChecked:{}, supMgrDetailTab:"products",
    accountsLocal:null, acctModalOpen:false, acctModalMode:"create", acctForm:{id:null,employeeId:"",name:"",role:"Cashier",password:"",status:"Active",dateCreated:""},
    saDashboard:null, saLoading:false, saError:"", acctRoleFilter:"", acctStatusFilter:"", acctCreatedNote:"",
    mgrNotifOpen:false, mgrNotificationsLocal:null,
  };

  setTableView=(key,patch)=>this.setState(s=>({tableViews:{...s.tableViews,[key]:{...s.tableViews[key],...patch}}}));
  recordTable(key,headers,rows,{emptyMessage,externalSearch=false,columnPicker=false,defaultHidden=[],toolbarActions=null}={}){
    const h=React.createElement,view=this.state.tableViews[key]||{},query=view.query||"",size=Number(view.size)||20;
    const hidden=columnPicker?(view.hiddenColumns||defaultHidden):[],visible=headers.map((_,i)=>i).filter(i=>!hidden.includes(headers[i]));
    const displayed=row=>columnPicker?h('tr',{key:row.key},(Array.isArray(row.props.children)?row.props.children.flat():[row.props.children]).filter((_,i)=>visible.includes(i))):row;
    const filtered=query.trim()?rows.filter(row=>searchMatches(recordText(row),query)):rows;
    const pages=Math.max(1,Math.ceil(filtered.length/size)),page=Math.min(Math.max(1,view.page||1),pages),start=(page-1)*size;
    const searchId="records-"+key;
    return h("section",{className:"record-list","aria-label":"Records"},[
      !externalSearch?h("div",{key:"toolbar",className:"record-toolbar"},[
        columnPicker?h('details',{key:'columns',className:'inventory-columns'},[h('summary',null,'Choose Columns'),h('div',null,headers.map(label=>label&&label!=='Actions'?h('label',{key:label},[h('input',{type:'checkbox',checked:!hidden.includes(label),disabled:!hidden.includes(label)&&visible.length===1,onChange:e=>this.setTableView(key,{hiddenColumns:e.target.checked?hidden.filter(v=>v!==label):[...hidden,label]})}),label]):null),h('button',{key:'reset',type:'button',className:'kita-button',onClick:()=>this.setTableView(key,{hiddenColumns:defaultHidden})},'Reset Columns'))]):null,
        h("label",{key:"search",className:"record-search",htmlFor:searchId},[uiIcon("search"),h("span",{className:"sr-only"},"Search records"),h("input",{id:searchId,type:"search",value:query,placeholder:"Search these records...",onChange:e=>this.setTableView(key,{query:e.target.value,page:1})})]),
        query?h("button",{key:"clear",type:"button",className:"kita-button",onClick:()=>this.setTableView(key,{query:"",page:1})},"Clear Search"):null,
        h("label",{key:"size",className:"record-page-size"},["Rows per Page",h("select",{value:size,onChange:e=>this.setTableView(key,{size:Number(e.target.value),page:1})},[10,20,50,100].map(n=>h("option",{key:n,value:n},n)))]),
        toolbarActions
      ]):null,
      table(visible.map(i=>headers[i]),filtered.slice(start,start+size).map(displayed),query?"No records match your table search.":emptyMessage),
      !filtered.length&&!emptyMessage&&query?h("p",{key:"empty",className:"record-empty",role:"status"},"No matching records. Try another search or clear your filters."):null,
      h("div",{key:"pagination",className:"record-pagination"},[
        h("span",{key:"count",role:"status","aria-live":"polite"},`${filtered.length?start+1:0}-${Math.min(start+size,filtered.length)} of ${filtered.length} records${query?" ("+rows.length+" total)":""}`),
        h("div",{key:"buttons",className:"pagination-actions"},[
          h("button",{type:"button",disabled:page===1,onClick:()=>this.setTableView(key,{page:page-1})},"Previous"),
          h("span",null,`${page} / ${pages}`),
          h("button",{type:"button",disabled:page===pages,onClick:()=>this.setTableView(key,{page:page+1})},"Next"),
        ]),
      ]),
    ]);
  }
  checkoutApprovalSignature=s=>JSON.stringify([s.authenticatedUser?.id,s.role,!!s.seniorApplied,s.seniorInfo?.name||'',s.seniorInfo?.idNumber||'',s.seniorInfo?.type||'senior',!!s.employeeDiscount,(s.cart||[]).map(l=>[String(l.productId),Number(l.qty),Number(l.originalPrice??l.unitPrice),Number(l.unitPrice),!!l.overridden,l.overrideReason||'',l.promo?.id??null,Number(l.promo?.discountPct||0)])]);
  componentDidUpdate() {
    // The custom logic runtime supplies no previous state. Keep our own snapshot
    // before triggering updates so nested state changes use the correct snapshot.
    const prevState=this.previousAppState||{};
    this.previousAppState=this.state;
    this.saveView();
    // Admins can own several stores; load them once after sign-in so the store switcher can appear.
    if(this.state.role==='admin'&&this.state.authenticatedUser&&!this.workspacesRequested){this.workspacesRequested=true;this.loadWorkspaces();}
    if(!this.state.authenticatedUser)this.workspacesRequested=false;
    if(this.state.discountManagerPin &&this.checkoutApprovalSignature(prevState)!==this.checkoutApprovalSignature(this.state)){
      this.setState({discountManagerPin:""});
    }
  }
  syncNavigationViewport=()=>{
    const compact=window.matchMedia("(max-width: 1023px)").matches;
    this.setState({compactNavigation:compact,...(!compact?{sidebarOpen:false}:{})});
  };
  sessionFetch=async(url,options)=>{
    const generation=this.sessionGeneration||0,authenticated=this.state.authStep==='in';
    const response=await fetch(url,options);
    const valid=()=>{if(authenticated&&generation!==(this.sessionGeneration||0))throw new Error('Session changed. Please sign in again.');};
    valid();
    const json=response.json.bind(response);
    response.json=async()=>{
      const body=await json();valid();
      if(authenticated&&[401,419].includes(response.status)){
        this.handleSessionResponse(response,body);
        throw new Error(body.message||'Please sign in again.');
      }
      return body;
    };
    return response;
  };
  startSessionWatch=()=>{
    clearInterval(this.sessionTimer);
    this.sessionTimer=setInterval(()=>{if(!document.hidden)this.checkSession();},120000);
  };
  checkSession=async()=>{
    if(this.state.authStep!=='in'||this.sessionChecking)return;
    this.sessionChecking=true;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
    try{const response=await this.sessionFetch('/auth/session',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});await response.json();}
    catch(error){/* A network outage is not proof that the account was deactivated. */}
    finally{clearTimeout(timer);this.sessionChecking=false;}
  };
  onSessionVisible=()=>{if(!document.hidden)this.checkSession();};
  endClientSession=(message,csrfToken)=>{
    this.sessionGeneration=(this.sessionGeneration||0)+1;
    clearInterval(this.sessionTimer);
    this.reportRequestId=(this.reportRequestId||0)+1;this.reportController?.abort();
    this.purchaseLoadId=(this.purchaseLoadId||0)+1;this.stockRequestId=(this.stockRequestId||0)+1;
    this.cartGeneration=(this.cartGeneration||0)+1;this.resetCheckoutChecks();
    this.confirmationResolve?.(false);this.confirmationResolve=null;
    if(window.KITA_AUTH){window.KITA_AUTH.user=null;if(csrfToken)window.KITA_AUTH.csrfToken=csrfToken;}
    this.setState({...this.emptySessionState,cashShift:null,cashShiftLoaded:false,cashShiftEntries:[],cashShiftExpected:null,cashShiftHistory:[],authStep:'login',role:null,screen:null,authenticatedUser:null,data:null,cart:[],newReqCart:[],accountsLocal:null,purchaseData:null,receivingSuccess:null,receivingRefreshError:'',registrationFromPurchase:false,productPickerOpen:false,productPickerIndex:0,supplierAccountsData:null,inventoryHistory:null,reportResult:null,saDashboard:null,confirmation:null,manualLookupOpen:false,seniorPwdOpen:false,overrideLine:null,acctModalOpen:false,discountManagerPin:'',approvalPin:'',approvalManagerId:'',currentApprovalPin:'',newApprovalPin:'',confirmApprovalPin:'',loginUsername:'',loginPassword:'',otpEmail:'',otpCode:'',mgrNotificationsLocal:[],notificationUnread:0,mgrNotifOpen:false,toasts:[],loginError:message||'Please sign in again.'});
  };
  componentDidMount() {
    this.emptySessionState={...this.state};
    this.onNotificationDismiss=e=>{if(!this.state.mgrNotifOpen)return;if(e.type==='keydown'?e.key==='Escape':!e.target.closest?.('.notif-wrap'))this.closeNotifications();};
    ['mousedown','keydown'].forEach(type=>document.addEventListener?.(type,this.onNotificationDismiss));
    window.addEventListener("online",this.checkSession);
    document.addEventListener("visibilitychange",this.onSessionVisible);
    this.monitoringTimer=setInterval(()=>{if(!document.hidden&&this.state.role==='superadmin'&&this.state.screen==='saDashboard')this.reloadSaDashboard();},30000);
    if(window.KITA_AUTH?.user?.role==='admin')this.loadWorkspaces();
    this.previousAppState=this.state;
    this.syncNavigationViewport();
    window.addEventListener("resize",this.syncNavigationViewport);
    if(window.KITA_AUTH?.loginError)this.setState({loginError:window.KITA_AUTH.loginError});
    const sessionUser=window.KITA_AUTH?.user;
    if(sessionUser) this.enterApp(sessionUser.role,null,sessionUser);

  }
  componentWillUnmount(){['mousedown','keydown'].forEach(type=>document.removeEventListener?.(type,this.onNotificationDismiss));clearInterval(this.sessionTimer);window.removeEventListener("online",this.checkSession);document.removeEventListener?.("visibilitychange",this.onSessionVisible);this.sessionGeneration=(this.sessionGeneration||0)+1;this.confirmationResolve?.(false);this.confirmationResolve=null; clearInterval(this.monitoringTimer); window.removeEventListener("resize",this.syncNavigationViewport); }
  trackLoad=async work=>{
    this.setState(s=>({pendingLoads:(s.pendingLoads||0)+1}));
    try{return await work();}finally{this.setState(s=>({pendingLoads:Math.max(0,(s.pendingLoads||1)-1)}));}
  };
  reloadCatalog=()=>{
    const generation=this.sessionGeneration||0;
    const requestId=this.catalogRequestId=(this.catalogRequestId||0)+1;
    this.catalogController?.abort();
    const controller=new AbortController();
    this.catalogController=controller;
    const timer=setTimeout(()=>controller.abort(),45000);
    return this.trackLoad(()=>this.sessionFetch(window.KITA_DATA_URL||'/api/kita-data',{headers:{Accept:"application/json"},credentials:"same-origin",signal:controller.signal}).then(async r=>{
    const m=await r.json(); this.handleSessionResponse(r,m); if(!r.ok||m.error) throw new Error(m.message||"Could not load data."); return m;
  }).then(m=>{if(requestId!==this.catalogRequestId||generation!==(this.sessionGeneration||0))return m;return new Promise(resolve=>this.setState({
    data:m,dataError:"",productsLocal:m.PRODUCTS.map(p=>({...p})),categoriesLocal:m.CATEGORIES,
    itemRequestsLocal:m.ITEM_REQUESTS,purchaseOrdersLocal:m.PURCHASE_ORDERS,receivingLocal:m.RECEIVING_RECORDS,
    adjustmentsLocal:m.ADJUSTMENTS,notificationsLocal:m.NOTIFICATIONS,cashiersLocal:m.USERS.cashier,
    fieldVersionHistoryLocal:m.FIELD_VERSION_HISTORY,suppliersLocal:m.SUPPLIERS,promotionsLocal:m.PROMOTIONS,checkoutPromotions:m.PROMOTIONS,
    rolesMatrix:this.state.rolesMatrix||this.defaultRolesMatrix(),mgrNotificationsLocal:this.state.mgrNotificationsLocal||[],
  },()=>resolve(m)));})).catch(error=>{
    if(requestId!==this.catalogRequestId)return;
    const message=error.name==='AbortError'?'Loading took too long. Please check your connection and try again.':error.message;
    if(generation===(this.sessionGeneration||0)&&requestId===this.catalogRequestId)this.setState({dataError:message});
    throw new Error(message);
  }).finally(()=>{clearTimeout(timer);if(this.catalogController===controller)this.catalogController=null;});
  };
  loadWorkspaces=()=>this.sessionFetch('/api/workspaces',{credentials:'same-origin',headers:{Accept:'application/json'}}).then(async r=>{
    const body=await r.json();if(!r.ok)throw new Error(body.message||'Could not load workspaces.');
    this.setState({assignedWorkspaces:body.workspaces,currentWorkspace:body.current});
  }).catch(e=>this.toast(e.message,'error'));
  selectWorkspace=async e=>{
    const select=e.target,workspace_id=Number(select.value);if(!workspace_id)return;
    const target=(this.state.assignedWorkspaces||[]).find(w=>Number(w.id)===workspace_id);
    if(!await this.requestConfirmation('Switch to '+String(target?.name||'this store').replace(/ workspace$/i,'')+'? The page will reload with the records of that store.',{title:'Switch Store',confirmLabel:'Switch'})){select.value=String(this.state.currentWorkspace);return;}
    try{await this.authPost('/api/workspaces/select',{workspace_id});window.location.reload();}
    catch(error){this.toast(error.message,'error');}
  };
  reloadAccounts=()=>this.trackLoad(()=>this.sessionFetch("/api/accounts",{headers:{Accept:"application/json"},credentials:"same-origin"}).then(async r=>{
    const body=await r.json(); this.handleSessionResponse(r,body); if(!r.ok) throw new Error(body.message||"Could not load accounts.");
      this.setState({accountsLocal:body.accounts}); if(this.state.role==='admin')this.loadWorkspaces(); return body.accounts;
  }));
  defaultRolesMatrix(){
    const roles=['Admin','Manager','Cashier'];
    const permissions={'Checkout':[0,1,1],'Refunds':[0,1,1],'Item Requests':[1,1,0],'Purchase Orders':[1,1,0],'Receiving':[0,1,0],'Inventory Adjustments':[1,1,0],'Promotions':[0,1,0],'Analytics':[1,1,0],'Approvals':[1,0,0],'Manager Accounts':[1,0,0],'Cashier Accounts':[1,1,0]};
    const modules=Object.keys(permissions);
    return {modules,roles,grid:modules.map(module=>({module,cells:permissions[module]}))};
  }
  toast=(message,tone)=>{ const id=Date.now()+Math.random(); const c=tone==="error"?{bg:"#fdeaea",fg:"#dc2626",bd:"#f5c6c6"}:tone==="warn"?{bg:"#fdf3dc",fg:"#92620a",bd:"#f3e0ac"}:{bg:"#e8f8ee",fg:"#16a34a",bd:"#bfe8d3"};
    if(this.state.screen==='mgrRegistration'){this.setState({registrationNotice:{message,tone:tone||'success'}},()=>{if(!this.state.categoryModalOpen&&typeof document!=='undefined')document.getElementById('registration-feedback')?.scrollIntoView({block:'nearest',behavior:'smooth'});});return;}
    this.setState(s=>({toasts:[...s.toasts,{id,message,style:{background:c.bg,color:c.fg,border:"1px solid "+c.bd,padding:"12px 16px",borderRadius:10,fontSize:13,fontWeight:600,marginBottom:8,boxShadow:"0 8px 24px rgba(10,40,30,0.12)",animation:"toastin .2s ease",minWidth:260}}]}));
    setTimeout(()=>this.setState(s=>({toasts:s.toasts.filter(t=>t.id!==id)})),3400);
  };
  currentUser=()=>{ const {data,role,authenticatedUser}=this.state; const account=((data&&data.USERS&&data.USERS[role])||[]).find(u=>String(u.id)===String(authenticatedUser?.id)); return {...(account||{}),name:authenticatedUser?.name||"",email:authenticatedUser?.email}; };

  onUsernameChange=e=>this.setState({loginUsername:e.target.value});
  onPasswordChange=e=>this.setState({loginPassword:e.target.value});
  toggleLoginPassword=()=>this.setState(s=>({loginPasswordShown:!s.loginPasswordShown}));
  onLoginKeyDown=e=>{
    if(e.key!=="Enter" || e.nativeEvent?.isComposing || e.isComposing) return;
    e.preventDefault();
    if(!e.repeat) this.doLogin();
  };
  backToPortalSelect=e=>{e?.preventDefault();if(this.loginBusy)return;this.setState({authStep:"login",pendingRole:null,loginUsername:"",loginPassword:"",loginPasswordShown:false,otpCode:"",otpEmail:"",loginError:""});};
  authPost=(url,payload,method="POST",signal,retried=false)=>this.trackLoad(()=>this.sessionFetch(url,{method,signal,headers:{"Content-Type":"application/json","Accept":"application/json","X-CSRF-TOKEN":(window.KITA_AUTH&&window.KITA_AUTH.csrfToken)||document.querySelector('meta[name="csrf-token"]')?.content||""},credentials:"same-origin",body:JSON.stringify(payload)}).then(async r=>{
    if(r.status===419&&!retried&&url===((window.KITA_AUTH&&window.KITA_AUTH.loginUrl)||'/login')){
      const refresh=await this.sessionFetch('/auth/csrf-token',{signal,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
      const token=await refresh.json();
      if(!refresh.ok||!token.csrf_token)throw new Error('Your session expired. Refresh this page and sign in again.');
      window.KITA_AUTH=window.KITA_AUTH||{};window.KITA_AUTH.csrfToken=token.csrf_token;
      return this.authPost(url,payload,method,signal,true);
    }
    const body=await r.json().catch(()=>{ throw new Error("Your session changed. Refresh the page to continue."); }); this.handleSessionResponse(r,body); if(!r.ok){ const msg=(body.errors && Object.values(body.errors)[0] && Object.values(body.errors)[0][0]) || body.message || "Request failed."; const err=new Error(msg); err.status=r.status; err.body=body; throw err; } if(this.state.authStep==='in'&&!url.startsWith('/api/notifications'))this.reloadNotifications(); return body; }));
  loginPost=async (url,payload)=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),30000);
    try { return await this.authPost(url,payload,"POST",controller.signal); }
    catch(error){
      if(error.name==="AbortError") throw new Error("Sign-in timed out. Please try again. If this continues, contact your administrator to check email delivery and server connectivity.");
      if(error instanceof TypeError) throw new Error("Cannot reach the server. Check your connection and refresh the page before trying again.");
      throw error;
    } finally { clearTimeout(timer); }
  };
  doLogin=e=>{
    e?.preventDefault();
    if(this.loginBusy) return;
    const emailInput=document.querySelector('.auth-card--login input[type="email"]');
    const passwordInput=document.querySelector('#login-password');
    const email=String(this.state.loginUsername||emailInput?.value||"").trim();
    const password=String(this.state.loginPassword||passwordInput?.value||"");
    markFields([['login-email',/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?'':email?'Enter a valid email address.':'Email is required.'],['login-password',password?'':'Password is required.']]);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!password){ this.setState({loginError:"Enter a valid email address and password."}); return; }
    this.loginBusy=true;
    this.setState({loginPending:true,loginError:"",loginPasswordShown:false});
    this.loginPost(window.KITA_AUTH?.loginUrl||"/login",{email,password}).then(res=>{
      if(res.csrf_token) window.KITA_AUTH.csrfToken=res.csrf_token;
      if(res.otp_required){ this.setState({authStep:"otp",otpEmail:res.email||email,loginPassword:"",otpCode:"",loginError:""}); return; }
      this.setState({loginPassword:"",loginError:""}); this.enterApp(res.role,res.dashboard,res);
    }).catch(error=>this.setState({loginError:error.message,loginPassword:""})).finally(()=>{this.loginBusy=false;this.setState({loginPending:false});});
  };
  onOtpChange=e=>this.setState({otpCode:String(e.target.value||"").replace(/\D/g,"").slice(0,6)});
  verifyOtp=e=>{
    e?.preventDefault();
    if(this.loginBusy) return;
    markFields([['login-otp',/^\d{6}$/.test(this.state.otpCode)?'':'Enter all 6 digits.']]);
    if(!/^\d{6}$/.test(this.state.otpCode)){ this.setState({loginError:"Enter the 6-digit OTP sent to your email."}); return; }
    this.loginBusy=true;
    this.setState({loginPending:true,loginError:""});
    this.loginPost("/otp/verify",{email:this.state.otpEmail,otp:this.state.otpCode}).then(res=>{
      if(res.csrf_token) window.KITA_AUTH.csrfToken=res.csrf_token;
      this.setState({otpCode:"",loginError:""}); this.enterApp(res.role,res.dashboard,res);
    }).catch(error=>this.setState({loginError:error.message,otpCode:"",...(error.message==="Your account has been deactivated. Please contact your operator."?{authStep:"login",loginPassword:"",otpEmail:""}:{})})).finally(()=>{this.loginBusy=false;this.setState({loginPending:false});});
  };
  enterApp=(role,dashboard,user)=>{
    this.emptySessionState??={...this.state};
    this.sessionGeneration=(this.sessionGeneration||0)+1;
    this.startSessionWatch();
    if(user?.password_setup_required){window.location.assign("/password/setup");return;}
    role=String(role||"").toLowerCase().replace(/[ _-]/g,"");
    const d={cashier:"cashDashboard",manager:"mgrDashboard",admin:"admDashboard",superadmin:"saDashboard"}[role];
    if(!d || !user?.name){ this.setState({authStep:"login",role:null,screen:null,loginError:"Your session could not be loaded. Refresh the page and sign in again."}); return; }
// Purchasing and account management load through goScreen when opened, so
// their requests do not compete with the initial dashboard/catalog request.
const view=this.savedView(role,user);
this.setState({...view?.tabs,role,authStep:"in",screen:view?.screen||d,authenticatedUser:user,cashShift:null,cashShiftLoaded:false,cashShiftEntries:[],cashShiftExpected:null,cashShiftHistory:[],mgrNotificationsLocal:[],notificationUnread:0,notificationNext:null,mgrNotifOpen:false},()=>{this.reloadNotifications();this.reloadCatalog().catch(()=>{});if(["cashier","manager"].includes(role))this.loadCashShift();if(view){this.loadScreen(view.screen);this.restoreSubView(view);}else if(role==="superadmin")this.reloadSaDashboard();else if(role==="cashier")this.loadCashierDashboard();});
  };
  logout=()=>{ this.authPost((window.KITA_AUTH&&window.KITA_AUTH.logoutUrl)||"/logout",{}).then(res=>{ this.forgetView(); if(window.KITA_AUTH) window.KITA_AUTH.csrfToken=res.csrf_token; this.endClientSession('',res.csrf_token); this.newSale(); this.setState({role:null,authenticatedUser:null,mgrNotificationsLocal:[],notificationUnread:0,mgrNotifOpen:false,data:null,accountsLocal:null,purchaseData:null,purchaseReceivingId:null,purchaseRequestDetail:null,newReqCart:[],cart:[],discountManagerPin:"",approvalPin:"",approvalManagerId:"",newApprovalPin:"",confirmApprovalPin:"",currentApprovalPin:"",refundTxn:null,authStep:"login",screen:null,pendingRole:null,loginUsername:"",loginPassword:"",otpEmail:"",loginError:""}); }).catch(error=>this.toast(error.message,"error")); };
  toggleSidebar=()=>this.setState(s=>({sidebarOpen:!s.sidebarOpen}),()=>{
    if(this.state.sidebarOpen && typeof document!=="undefined")document.querySelector("#app-sidebar .drawer-close")?.focus();
  });
  closeSidebar=()=>this.setState({sidebarOpen:false},()=>document.getElementById("sidebar-toggle")?.focus());
  onShellKeyDown=e=>{
    if(!this.state.sidebarOpen || !this.state.compactNavigation)return;
    if(e.key==="Escape"){e.preventDefault();this.closeSidebar();}
    if(e.key==="Tab"){
      const nodes=[...document.querySelectorAll("#app-sidebar button:not([disabled])")].filter(el=>el.getClientRects().length);
      const first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
    }
  };
  confirmNavigation=async()=>{
    const dirty=(this.state.screen==='mgrRequest'&&this.state.newReqCart?.length)||(this.state.screen==='mgrRegistration'&&!this.state.regSaved&&(this.state.regEditing||this.state.regProductName));
    return !dirty||await this.requestConfirmation('You have an unfinished form. Leave this page? Your form remains available until cleared or saved.',{title:'Leave Form'});
  };
  // A reload keeps the current module and tab. Kept per browser tab, only for the same account, and cleared on logout.
  viewScreens={
    cashier:['cashDashboard','pos','refunds','shift'],
    manager:['mgrDashboard','pos','refunds','shift','cashDrawers','mgrRequest','mgrRequestView','purchaseOrders','mgrPO','mgrPurchaseHistory','mgrInventory','mgrCategories','mgrRegistration','archive','admReports','mgrCashiers','mgrPromotions','mgrSupplier','supplierAccounts'],
    admin:['admDashboard','admPurchasedOrders','admForwarded','admDisapproved','purchaseOrders','admReceivingApprovals','mgrCategories','mgrRegistration','mgrInventory','admInventoryApprovals','admSuppliers','admReports','archive','admManagers','admNotifications','supplierAccounts'],
    superadmin:['saDashboard','saAdmins','saRoles','saBackup','saAudit'],
  };
  viewTabs=['invTab','receivingTab','cashTab','archiveTab','catTab','promoTab','promoSideTab','rolesTab','inventoryHistoryOpen','inventoryView'];
  saveView(){
    const {authStep,authenticatedUser,screen}=this.state;
    if(authStep!=='in'||!screen)return;
    const tabs=Object.fromEntries(this.viewTabs.filter(k=>this.state[k]!==undefined).map(k=>[k,this.state[k]]));
    try{window.sessionStorage.setItem('kita.view',JSON.stringify({user:authenticatedUser?.email,screen,tabs}));}catch(error){/* Storage can be unavailable; the app then opens on the dashboard. */}
  }
  savedView(role,user){
    try{
      const view=JSON.parse(window.sessionStorage.getItem('kita.view'));
      if(!view||view.user!==user.email||!this.viewScreens[role]?.includes(view.screen))return null;
      return {screen:view.screen,tabs:Object.fromEntries(this.viewTabs.filter(k=>view.tabs?.[k]!==undefined).map(k=>[k,view.tabs[k]]))};
    }catch(error){return null;}
  }
  forgetView(){try{window.sessionStorage.removeItem('kita.view');}catch(error){/* Nothing was saved. */}}
  restoreSubView({screen,tabs}){
    if(screen!=='mgrInventory')return;
    if(tabs.inventoryHistoryOpen)this.openInventoryView(tabs.inventoryView);
    else if(['writeoffs','recall','reconciliation','expiry'].includes(tabs.invTab))this.loadInventoryWorkflows();
  }
  loadScreen(key){
    if(key==='auditLog')this.loadAuditLog();
    if(key==='cashDashboard')this.loadCashierDashboard(); if(key==='cashDrawers'){this.loadCashShift();this.loadCashShiftHistory();} if(["mgrRequest","mgrRequestView","mgrPurchaseHistory","mgrPO","mgrSupplier","admSuppliers","admPurchasedOrders","admForwarded","admDisapproved","admReceivingApprovals"].includes(key)&&!this.state.purchaseData&&!this.state.purchaseLoading)this.reloadPurchasing().catch(()=>{}); if(key==="supplierAccounts")this.loadSupplierAccounts(); if(key==="purchaseOrders"&&!this.state.purchaseData&&!this.state.purchaseLoading)this.reloadPurchasing().catch(()=>{}); if(key==="saDashboard")this.reloadSaDashboard(); if(key==="saBackup")this.loadSaRecords("backup"); if(key==="saAudit")this.loadSaRecords("audit");if(key==="saRoles")this.loadSaRoles(); if(["mgrCashiers","admManagers","saAdmins"].includes(key)&&!this.state.accountsLocal)this.reloadAccounts().catch(error=>this.toast(error.message,"error")); if(key==="shift") this.reloadCatalog().catch(()=>this.toast("Could not refresh shift transactions.","error"));
  }
  goScreen=key=>async()=>{ if(key===this.state.screen){this.setState({supMgrScreen:"list",supMgrDetailId:null,supplierDetailId:null,inventoryHistoryOpen:false,supplierBalanceDetail:null,sidebarOpen:false});return;}if(!await this.confirmNavigation())return;this.setState({screen:key,supMgrScreen:['mgrSupplier','admSuppliers'].includes(key)?'list':this.state.supMgrScreen,supMgrDetailId:['mgrSupplier','admSuppliers'].includes(key)?null:this.state.supMgrDetailId,supplierDetailId:key==='admSuppliers'?null:this.state.supplierDetailId,inventoryHistoryOpen:key==='mgrInventory'?false:this.state.inventoryHistoryOpen,sidebarOpen:false}); this.loadScreen(key); };

  simScannerDisconnect=()=>{ this.setState({scannerConnected:false}); this.toast("Scanner disconnected — use manual entry.","warn"); };
  simPaymentTimeout=()=>{ if(this.state.paymentState==="processing"||this.state.paymentState==="pending"){ this.setState({paymentState:"timeout"}); this.toast("Payment timed out.","error"); } else this.toast("Start an e-wallet payment first.","warn"); };
  simDamagedBarcode=()=>{ this.setState({screen:"mgrRegistration"}); this.toast("Damaged barcode auto-regenerated for Nissin Cup Noodles Beef.","warn"); };
  simDuplicateRefund=()=>{ this.setState({screen:"refunds",refundLookup:"TXN-88213"}); setTimeout(()=>this.doRefundLookup(),50); };

  // ---- Checkout / cart ----
  setBarcodeInput=e=>this.setState({barcodeInput:e.target.value});
  onBarcodeKey=e=>{ if(e.key==="Enter") this.scanBarcode(); };
  scanBarcode=(source='scan')=>{ const {data,barcodeInput,productsLocal}=this.state; if(!data||!barcodeInput.trim()) return;
    if(!this.state.scannerConnected){ this.toast("Scanner disconnected. Use Manual Product Lookup.","error"); this.setState({barcodeInput:""}); return; }
    const code=barcodeInput.trim();
    const normalizedCode=code.replace(/\D/g,"");
    const findProduct=catalog=>catalog.find(p=>p.barcodeStatus!=='Pending receiving'&&String(p.barcode||"").trim()===code)||(/^\d+$/.test(code)?catalog.find(p=>p.barcodeStatus!=='Pending receiving'&&String(p.id)===code):null);
    const productCatalog=productsLocal||data.PRODUCTS;
    // A unit barcode identifies one physical piece: it adds exactly one of that product and can only be sold once.
    const unit=(data.UNIT_BARCODES||[]).find(u=>String(u.barcode).trim().toLowerCase()===code.toLowerCase());
    if(unit){
      const unitProduct=productCatalog.find(p=>Number(p.id)===Number(unit.productId)&&p.barcodeStatus!=='Pending receiving');
      if(unit.status==='Sold'){ this.toast("This unit was already sold.","error"); this.setState({barcodeInput:""}); return; }
      if(this.state.cart.some(l=>(l.unitBarcodes||[]).includes(unit.barcode))){ this.toast("This unit is already in the cart.","error"); this.setState({barcodeInput:""}); return; }
      if(unitProduct){
        const before=this.state.cart.find(l=>l.productId===unitProduct.id)?.qty||0;
        Promise.resolve(this.addProductToCart(unitProduct,false,source)).then(()=>{
          const line=this.state.cart.find(l=>l.productId===unitProduct.id);
          if(line&&line.qty>before)this.setState(s=>({cart:s.cart.map(l=>l.productId===unitProduct.id?{...l,unitBarcodes:[...(l.unitBarcodes||[]),unit.barcode]}:l)}));
        });
        this.setState({barcodeInput:""}); return;
      }
    }
    const p=findProduct(productCatalog);
    if(p){ this.addProductToCart(p,false,source); this.setState({barcodeInput:""}); return; }
    if(this.barcodeCatalogLookup)return;
    const lookup={};this.barcodeCatalogLookup=lookup;this.setState({barcodeCatalogLookup:true});
    const actor=this.state.authenticatedUser,generation=this.cartGeneration||0;
    this.reloadCatalog().then(()=>{
      if(actor!==this.state.authenticatedUser||generation!==(this.cartGeneration||0))return;
      const refreshed=this.state.productsLocal||[];
      const refreshedProduct=findProduct(refreshed);
      if(refreshedProduct){ this.addProductToCart(refreshedProduct,false,source); this.setState({barcodeInput:""}); return; }
      this.toast("Unrecognized barcode - sent to manual lookup.","error"); this.setState({barcodeInput:"",manualLookupOpen:true});
    }).catch(()=>{if(actor!==this.state.authenticatedUser||generation!==(this.cartGeneration||0))return;this.toast("Could not refresh the product catalog.","error");this.setState({barcodeInput:"",manualLookupOpen:true});}).finally(()=>{if(this.barcodeCatalogLookup!==lookup)return;this.barcodeCatalogLookup=null;if(actor===this.state.authenticatedUser&&generation===(this.cartGeneration||0))this.setState({barcodeCatalogLookup:false});});
  };
  sellableStock=p=>Number(p?.sellableStock??0);
  // Stock sells first-in-first-out and each batch has its own price, so one cart line holds only as many units as the oldest price still has.
  saleLimit=p=>Math.min(this.sellableStock(p),p?.priceRunQty==null?Infinity:Number(p.priceRunQty));
  priceLimitMessage=p=>`Only ${this.saleLimit(p)} units of ${p.name} are left at ${peso(p.price)}. Complete this sale first, then sell the rest at the next batch price.`;
  checkoutSetState=patch=>new Promise(resolve=>this.setState(patch,resolve));
  resetCheckoutChecks=()=>{
    for(const controller of this.stockControllers||[])controller.abort();
    this.stockControllers=new Set();this.stockSelectionQueue=null;this.stockAddBatch=null;this.stockSelections=0;this.stockCheckoutChecking=false;this.stockCheckoutToken=null;this.lastStockSelectionIds=[];this.barcodeCatalogLookup=null;
    this.setState({stockSelectionPending:0,checkoutStockChecking:false,checkoutStockError:'',barcodeCatalogLookup:false,quantityDrafts:{},quantityErrors:{}});
  };
  refreshStockAvailability=async(productId,quantity,productIds)=>{
    const actor=this.state.authenticatedUser,requestId=(this.stockRequestId||0)+1;this.stockRequestId=requestId;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
    this.stockControllers??=new Set();this.stockControllers.add(controller);
    try{
      const params=new URLSearchParams();
      if(productId){params.set('productId',productId);params.set('quantity',quantity);}
      else if(productIds)for(const id of [...new Set(productIds.map(String))])params.append('productIds[]',id);
      const suffix=params.size?'?'+params:'';
      const response=await this.sessionFetch('/api/inventory/availability'+suffix,{headers:{Accept:'application/json'},credentials:'same-origin',cache:'no-store',signal:controller.signal});
      const body=await response.json();this.handleSessionResponse(response,body);
      if(!response.ok)throw new Error(Object.values(body.errors||{})[0]?.[0]||body.message||'Cannot verify sellable stock. Try again.');
      if(actor!==this.state.authenticatedUser)throw new Error('Session changed. Select the product again.');
      if(requestId>=(this.stockAppliedId||0)){
        this.stockAppliedId=requestId;
        const fresh=new Map(body.products.map(p=>[String(p.id),p]));
        const merge=items=>(items||[]).map(p=>fresh.has(String(p.id))?{...p,...fresh.get(String(p.id))}:p);
        await this.checkoutSetState(s=>({productsLocal:merge(s.productsLocal||s.data?.PRODUCTS),data:s.data?{...s.data,BUSINESS_DATE:body.businessDate,PRODUCTS:merge(s.data.PRODUCTS)}:s.data,stockAvailabilityError:'',stockCheckedAt:body.checkedAt,...(Array.isArray(body.activePromotions)?{checkoutPromotions:body.activePromotions,cart:s.cart.map(l=>({...l,promo:body.activePromotions.find(p=>((p.productIds||[]).some(id=>String(id)===String(l.productId))||(p.type==='Category-Wide'&&p.category===(fresh.get(String(l.productId))||(s.productsLocal||[]).find(x=>x.id===l.productId))?.category))&&!this.promotionReason(fresh.get(String(l.productId))||(s.productsLocal||[]).find(x=>x.id===l.productId),p.type,body.businessDate))||null}))}:{})}));
      }
      return body.products;
    }catch(error){throw new Error(error.name==='AbortError'?'Stock check timed out. Try again before selling.':error.message);}finally{clearTimeout(timer);this.stockControllers?.delete(controller);}
  };
  queueStockSelection=work=>{
    if(this.checkoutInFlight||this.stockCheckoutChecking||this.state.paymentState==='processing')return Promise.resolve(false);
    const generation=this.cartGeneration||0,actor=this.state.authenticatedUser;
    const current=()=>generation===(this.cartGeneration||0)&&actor===this.state.authenticatedUser;
    this.stockSelections=(this.stockSelections||0)+1;
    this.setState({stockSelectionPending:this.stockSelections,checkoutStockError:''});
    const queued=(this.stockSelectionQueue||Promise.resolve()).then(async()=>{
      if(!current())return false;
      return await work(current);
    }).catch(error=>{if(current()){this.setState({checkoutStockError:error.message});this.toast(error.message,'error');}return false;}).finally(()=>{
      if(current()){this.stockSelections=Math.max(0,(this.stockSelections||0)-1);this.setState({stockSelectionPending:this.stockSelections});}
    });
    this.stockSelectionQueue=queued;return queued;
  };
  retryStockCheck=async()=>{
    if(this.stockSelections||this.stockCheckoutChecking||this.checkoutInFlight)return;
    const ids=this.state.cart.length?this.state.cart.map(l=>l.productId):this.lastStockSelectionIds;
    if(!ids?.length)return;
    const token={};this.stockCheckoutToken=token;this.stockCheckoutChecking=true;this.setState({checkoutStockChecking:true,checkoutStockError:''});
    try{await this.refreshStockAvailability(null,null,ids);if(this.stockCheckoutToken===token)this.toast('Stock verified. Add the product again or complete the sale.');}
    catch(error){if(this.stockCheckoutToken===token)this.setState({checkoutStockError:error.message});}
    finally{if(this.stockCheckoutToken===token){this.stockCheckoutChecking=false;this.setState({checkoutStockChecking:false});}}
  };
  promoStatus=(p)=>{ if(p.endedAt) return "Ended"; const today=this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10); if(today<p.startDate) return "Scheduled"; if(today>p.endDate) return "Expired"; return "Active"; };
  promotionReason=(product,type=this.state.promoType,date)=>{
    if(!product||product.status!=='Active'||product.archivedAt)return 'This product is inactive or archived.';
    if(!product.category)return 'Add a category to this product first.';
    const today=this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10),reference=date||today;
    const expiry=Object.prototype.hasOwnProperty.call(product,'promotionExpiry')?product.promotionExpiry:product.expiry;
    const days=expiry?Math.round((Date.parse(expiry+'T00:00:00Z')-Date.parse(reference+'T00:00:00Z'))/86400000):null;
    if(days!==null&&days<=0)return 'This product is expired and cannot be selected for promotion.';
    if(type==='Near-Expiry'&&days===null)return 'Near-expiry promotions require stock with a recorded expiration date.';
    if(Number(product.expiredStock)>0&&Number(product.sellableStock)<=0)return 'This product has no unexpired stock available for promotion.';
    return '';
  };
  promotionDaysLeft=product=>{
    const expiry=product&&Object.prototype.hasOwnProperty.call(product,'promotionExpiry')?product.promotionExpiry:product?.expiry;
    const today=this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10);
    return expiry?Math.round((Date.parse(expiry+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000):null;
  };
  nearExpiryPromotionProduct=(product,referenceDate)=>{
    const days=this.promotionDaysLeft(product);
    return Number.isInteger(days)&&days>0&&days<=30&&this.sellableStock(product)>0&&!this.promotionReason(product,'Near-Expiry',referenceDate||this.promotionReferenceDate());
  };
  canPickPromotionProduct=(product,type=this.state.promoType)=>type==='Near-Expiry'?this.nearExpiryPromotionProduct(product):!this.promotionReason(product,type,this.promotionReferenceDate());
  nearExpiryPromotionProducts=()=> (this.state.data?.PRODUCTS||[]).filter(p=>this.nearExpiryPromotionProduct(p)).sort((a,b)=>this.promotionDaysLeft(a)-this.promotionDaysLeft(b)||a.name.localeCompare(b.name)||Number(a.id)-Number(b.id));
  promotionExpiryDetails=product=>{
    const h=React.createElement,days=this.promotionDaysLeft(product),expiry=Object.prototype.hasOwnProperty.call(product,'promotionExpiry')?product.promotionExpiry:product.expiry;
    return days!==null&&Number.isFinite(days)?h('small',{className:'promotion-expiry-details'+(days<=7?' is-urgent':'')},[h('span',null,(days===1?'Expires tomorrow - 1 day left':days+' days left')+' | Expiry: '+expiry),h('span',null,'Available: '+this.sellableStock(product)+' '+(product.stockUnit||product.unit||'units'))]):null;
  };
  activePromo=productId=>{
    const list=this.state.checkoutPromotions??this.state.promotionsLocal;if(!list)return null;
    const product=(this.state.productsLocal||this.state.data?.PRODUCTS||[]).find(p=>String(p.id)===String(productId));
    return list.find(pr=>((pr.productIds||[]).some(id=>String(id)===String(productId))||(pr.type==='Category-Wide'&&pr.category===product?.category))&&this.promoStatus(pr)==='Active'&&!this.promotionReason(product,pr.type))||null;
  };
  addProductToCart=(p,manual,source='scan')=>{
    if(this.checkoutInFlight||this.stockCheckoutChecking||this.state.paymentState==='processing')return Promise.resolve(false);
    const generation=this.cartGeneration||0,actor=this.state.authenticatedUser;
    if(source==='button'&&this.stockSelections)return Promise.resolve(false);
    const existing=this.stockAddBatch;
    if(existing&&!existing.started&&existing.generation===generation&&existing.actor===actor){existing.items.push({p,manual});return existing.promise;}
    const batch={items:[{p,manual}],generation,actor,started:false};this.stockAddBatch=batch;
    batch.promise=this.queueStockSelection(async current=>{
      batch.started=true;
      const ids=[...new Set(batch.items.map(item=>String(item.p.id)))];this.lastStockSelectionIds=ids;
      const products=await this.refreshStockAvailability(null,null,ids);
      if(!current())return false;
      const fresh=new Map(products.map(product=>[String(product.id),product]));
      for(const item of batch.items){if(!current())return false;const product=fresh.get(String(item.p.id));if(!product)throw new Error('Selected product is unavailable to this account.');await this.addVerifiedProductToCart(product,item.manual);}
      return true;
    });
    return batch.promise;
  };
  addVerifiedProductToCart=async(p,manual)=>{
    if(p.status==="Quarantine"){ this.toast(`"${p.name}" is quarantined — blocked from sale.`,"error"); return; }
    if(p.status!=="Active"||this.sellableStock(p)<=0){ this.toast(`"${p.name}" has no sellable stock. ${(p.exclusionReasons||[]).join('; ')}`,"error"); return; }
    const existing=this.state.cart.find(l=>l.productId===p.id);
    if(existing && existing.qty>=this.saleLimit(p)){ this.toast(this.saleLimit(p)<this.sellableStock(p)?this.priceLimitMessage(p):`Only ${this.sellableStock(p)} units of ${p.name} are available.`,"error"); return; }
    if(existing){ await this.checkoutSetState(s=>({cart:s.cart.map(l=>l.productId===p.id?{...l,qty:l.qty+1,manualQty:(l.manualQty||0)+(manual?1:0),manual:!!(l.manualQty||manual),lastEntryMethod:manual?"Manual lookup":"Barcode",pulse:true}:l)})); this.toast(`Added 1 more "${p.name}".`);
      setTimeout(()=>this.setState(s=>({cart:s.cart.map(l=>l.productId===p.id?{...l,pulse:false}:l)})),900); return; }
    const promo=this.activePromo(p.id);
    await this.checkoutSetState(s=>({cart:[...s.cart,{lineId:Date.now()+Math.random(),productId:p.id,name:this.productLabel(p),qty:1,unitPrice:p.price,originalPrice:p.price,vatClass:p.vatClass,manual:!!manual,manualQty:manual?1:0,lastEntryMethod:manual?"Manual lookup":"Barcode",
      overridden:false,overrideReason:"",overrideApprover:"",promo,pulse:false}]}));
    this.toast(`Added "${p.name}"${manual?" (Manual Entry)":""}${promo?" — promo "+promo.name+" applied":""}.`);
  };
  setCartQuantityDraft=lineId=>e=>{
    const value=e.target.value;
    if(!/^[0-9]*$/.test(value)){this.setState(s=>({quantityErrors:{...s.quantityErrors,[lineId]:'Enter whole numbers only.'}}));return;}
    this.setState(s=>({quantityDrafts:{...s.quantityDrafts,[lineId]:value},quantityErrors:{...s.quantityErrors,[lineId]:undefined}}));
  };
  updateCartQuantity=(lineId,raw)=>{
    if(this.stockSelections||this.stockCheckoutChecking||this.checkoutInFlight||this.state.paymentState==='processing')return Promise.resolve(false);
    const qty=Number(raw),line=this.state.cart.find(l=>l.lineId===lineId);
    if(!line)return Promise.resolve(false);
    if(!/^[0-9]+$/.test(String(raw))||!Number.isInteger(qty)||qty<1||qty>1000000){this.setState(s=>({quantityErrors:{...s.quantityErrors,[lineId]:'Enter a whole quantity between 1 and 1,000,000.'}}));return Promise.resolve(false);}
    if(qty===line.qty){this.setState(s=>({quantityDrafts:{...s.quantityDrafts,[lineId]:undefined},quantityErrors:{...s.quantityErrors,[lineId]:undefined}}));return Promise.resolve(true);}
    return this.queueStockSelection(async current=>{
      try{
        if(qty>line.qty)await this.refreshStockAvailability(line.productId,qty);
        if(!current()||!this.state.cart.some(l=>l.lineId===lineId))return false;
        await this.checkoutSetState(s=>({cart:s.cart.map(l=>{
          if(l.lineId!==lineId)return l;
          const change=qty-l.qty;let manualQty=l.manualQty||0;
          if(change>0&&l.lastEntryMethod==='Manual lookup')manualQty+=change;
          if(change<0&&(l.lastEntryMethod==='Manual lookup'?manualQty>0:l.qty===manualQty))manualQty+=change;
          manualQty=Math.max(0,Math.min(qty,manualQty));return {...l,qty,manualQty,manual:manualQty>0};
        }),quantityDrafts:{...s.quantityDrafts,[lineId]:undefined},quantityErrors:{...s.quantityErrors,[lineId]:undefined}}));
        return true;
      }catch(error){if(current())this.setState(s=>({quantityErrors:{...s.quantityErrors,[lineId]:error.message}}));throw error;}
    });
  };
  stepQty=(lineId,delta)=>()=>{
    const line=this.state.cart.find(l=>l.lineId===lineId);if(!line)return Promise.resolve(false);
    const raw=this.state.quantityDrafts?.[lineId]??line.qty;
    if(!/^[0-9]+$/.test(String(raw)))return this.updateCartQuantity(lineId,raw);
    return this.updateCartQuantity(lineId,String(Math.max(1,Number(raw)+delta)));
  };
  removeLine=lineId=>()=>this.setState(s=>({cart:s.cart.filter(l=>l.lineId!==lineId),quantityDrafts:{...s.quantityDrafts,[lineId]:undefined},quantityErrors:{...s.quantityErrors,[lineId]:undefined}}));
  openManualLookup=()=>this.setState({manualLookupOpen:true,manualSearch:"",manualCategory:"",manualSubcategoryId:"",manualLookupPage:0});
  closeManualLookup=()=>this.setState({manualLookupOpen:false});
  setManualSearch=e=>this.setState({manualSearch:e.target.value,manualLookupPage:0});
  addManualProduct=p=>()=>{ if(this.stockSelections||this.stockCheckoutChecking)return;this.addProductToCart(p,true,'button'); this.setState({manualLookupOpen:false}); };

  openSeniorPwd=()=>this.setState({seniorPwdOpen:true});
  closeSeniorPwd=()=>this.setState({seniorPwdOpen:false});
  setSeniorField=field=>e=>this.setState(s=>({seniorForm:{...s.seniorForm,[field]:e.target.value}}));
  applySeniorPwd=()=>{ const {name,idNumber}=this.state.seniorForm; markFields([['seniorName',name?'':'Full name is required.'],['seniorId',idNumber?'':'ID number is required.']]); if(!name||!idNumber){ this.toast("Name and ID number are required.","error"); return; }
    const type=this.state.seniorForm.type==='pwd'?'pwd':'senior';this.setState({seniorApplied:true,seniorInfo:{name,idNumber,type},employeeDiscount:false,seniorPwdOpen:false});this.toast((type==='pwd'?'PWD':'Senior')+' 10% discount applied after promotion.'); };
  removeSenior=()=>this.setState({seniorApplied:false,seniorInfo:null});
  toggleEmployeeDiscount=()=>this.setState(s=>({employeeDiscount:!s.employeeDiscount,seniorApplied:false,seniorInfo:null}));

  openOverride=lineId=>()=>{const managers=(this.state.data.USERS?.manager||[]).filter(m=>m.status==="Active");this.overrideBusy=false;this.setState({overrideLine:lineId,overrideStep:"pin",overrideManagerId:this.state.discountManagerId||(managers.length===1?String(managers[0].id):""),overridePin:"",overrideReason:"",overridePrice:"",overrideMin:0,overrideError:"",overrideBusy:false});};
  closeOverride=()=>this.setState({overrideLine:null,overridePin:""});
  setOverrideReason=e=>this.setState({overrideReason:e.target.value,overrideError:""});
  setOverridePin=e=>this.setState({overridePin:e.target.value.replace(/\D/g,"").slice(0,4),overrideError:""});
  setOverrideManager=e=>this.setState({overrideManagerId:e.target.value,overridePin:"",overrideError:""});
  setOverridePrice=e=>this.setState({overridePrice:e.target.value,overrideError:""});
  unlockOverride=async e=>{e?.preventDefault?.();
    const {overrideLine,overrideManagerId,overridePin}=this.state;
    if(this.overrideBusy)return;
    if(!overrideManagerId||!/^\d{4}$/.test(overridePin)){this.setState({overrideError:"Select the manager and enter the 4-digit PIN."});return;}
    const line=this.state.cart.find(l=>l.lineId===overrideLine);if(!line)return;
    this.overrideBusy=true;this.setState({overrideBusy:true,overrideError:""});
    try{const result=await this.authPost("/api/price-overrides/authorize",{manager_id:Number(overrideManagerId),manager_pin:overridePin,productId:line.productId});
      if(this.state.overrideLine===overrideLine)this.setState({overrideStep:"price",overrideMin:Number(result.minimum)});}
    catch(error){this.setState({overridePin:"",overrideError:error.message});}
    finally{this.overrideBusy=false;this.setState({overrideBusy:false});}
  };
  confirmOverride=e=>{e?.preventDefault?.(); if(this.overrideDeclining||this.state.overrideStep!=="price")return;
    const {overrideLine,overrideReason,overridePin,overrideManagerId,overridePrice,overrideMin}=this.state;
    const line=this.state.cart.find(l=>l.lineId===overrideLine);if(!line)return;
    const regular=Number(line.originalPrice??line.unitPrice),price=Number(overridePrice);
    if(!this.validAmount(overridePrice)||price<overrideMin||price>=regular){this.setState({overrideError:"Enter a price from "+peso(overrideMin)+" to below "+peso(regular)+"."});return;}
    if(!overrideReason.trim()){this.setState({overrideError:"Reason is required."});return;}
    const approver=(this.state.data.USERS?.manager||[]).find(m=>String(m.id)===String(overrideManagerId))?.name||"Manager";
    this.setState({cart:this.state.cart.map(l=>l.lineId===overrideLine?{...l,overridden:true,overrideReason:overrideReason.trim(),overrideApprover:approver,unitPrice:Math.round(price*100)/100}:l),overrideLine:null,overridePin:""});
    // Set after the cart change, which clears any earlier PIN, so payment does not ask for it again.
    setTimeout(()=>this.setState({discountManagerId:overrideManagerId,discountManagerPin:overridePin}),0);
    this.toast("Price override approved.");
  };

  setPaymentMethod=m=>()=>this.setState({paymentMethod:m,paymentState:"idle"});
  setEwalletProvider=e=>this.setState({ewalletProvider:e.target.value});
  setTendered=e=>this.setState({tendered:e.target.value});
  cashTendered=total=>{
    if(!this.validAmount(this.state.tendered)||Number(this.state.tendered)>99999999.99){markFields([["tendered","Enter a valid amount."]]);this.toast("Enter a valid amount received with at most two decimal places.","error");return null;}
    const tendered=Number(this.state.tendered);
    if(Math.round(tendered*100)<Math.round(total*100)){markFields([["tendered","Amount is less than the total due."]]);this.toast("Amount received is less than the total due.","error");return null;}
    return tendered;
  };
  checkoutLineAmounts=line=>{
    const base=Math.round(Number(line.originalPrice??line.unitPrice)*100)*line.qty,effective=Math.round(Number(line.unitPrice)*100)*line.qty;
    const promotionRate=this.state.employeeDiscount?0:Number(line.promo?.discountPct||0),basisPoints=Math.round(promotionRate*100);
    const afterPromotion=Math.round(effective*(10000-basisPoints)/10000),rate=this.state.employeeDiscount||this.state.seniorApplied?10:0,net=Math.round(afterPromotion*(100-rate)/100);
    return {base,net,promotionDiscount:effective-afterPromotion,customerDiscount:afterPromotion-net,overrideDiscount:base-effective};
  };
  computeTotals=()=>{
    const totals={subtotal:0,discount:0,promotionDiscount:0,customerDiscount:0,overrideDiscount:0,grandTotal:0,vatable:0,vatExempt:0,vat:0};
    for(const line of this.state.cart){const amount=this.checkoutLineAmounts(line);totals.subtotal+=amount.base;totals.grandTotal+=amount.net;for(const key of ['promotionDiscount','customerDiscount','overrideDiscount'])totals[key]+=amount[key];}
    totals.discount=totals.subtotal-totals.grandTotal;totals.vatExempt=totals.grandTotal;
    for(const key of Object.keys(totals))totals[key]/=100;return totals;
  };
  startPayment=async()=>{
    if(this.overrideDeclining){this.toast('Wait for the manager decision to finish.','error');return;}
    if(this.stockSelections||this.stockCheckoutChecking)return;
    if(Object.values(this.state.quantityErrors||{}).some(Boolean)){this.toast('Correct the highlighted quantity before payment.','error');return;}
    const edited=this.state.cart.find(line=>this.state.quantityDrafts?.[line.lineId]!==undefined&&String(this.state.quantityDrafts[line.lineId])!==String(line.qty));
    if(edited){await this.updateCartQuantity(edited.lineId,this.state.quantityDrafts[edited.lineId]);return;}
    if(this.checkoutInFlight || this.state.paymentState==="processing") return;
    if(this.state.cart.length===0){ this.toast("Cart is empty.","error"); return; }
    const generation=this.cartGeneration||0,actor=this.state.authenticatedUser;
    const token={};this.stockCheckoutToken=token;this.stockCheckoutChecking=true;this.setState({checkoutStockChecking:true,checkoutStockError:''});
    let fresh;
    try{fresh=await this.refreshStockAvailability(null,null,this.state.cart.map(l=>l.productId));}
    catch(error){if(this.stockCheckoutToken===token){this.setState({checkoutStockError:error.message});this.toast(error.message,'error');}return;}
    finally{if(this.stockCheckoutToken===token){this.stockCheckoutChecking=false;this.setState({checkoutStockChecking:false});}}
    if(generation!==(this.cartGeneration||0)||actor!==this.state.authenticatedUser||!this.state.cart.length)return;
    const catalog=fresh||[];
    for(const line of this.state.cart){
      const product=catalog.find(p=>String(p.id)===String(line.productId));
      if(!product || product.status!=="Active" || line.qty>this.saleLimit(product)){
        this.toast(product?(this.saleLimit(product)<this.sellableStock(product)?this.priceLimitMessage(product):`Only ${this.sellableStock(product)} sellable units of ${line.name} are available. Please update the cart.`):"A cart product is unavailable.","error");
        return;
      }
    }
    const total=Number(this.computeTotals().grandTotal.toFixed(2));
    if(this.discountNeedsApproval() && (!this.state.discountManagerId || !/^\d{4}$/.test(this.state.discountManagerPin||""))){markFields([['discountManager',this.state.discountManagerId?'':'Select the approving manager.'],['discountPin',/^\d{4}$/.test(this.state.discountManagerPin||'')?'':'Enter the 4-digit PIN.']]);
      this.toast("Discounts require a manager and their 4-digit PIN before payment.","error"); return;
    }
    if(this.state.paymentMethod==="cash"){
      if(this.cashTendered(total)===null)return;
      return this.finalizeTransaction();
    }
    // Cash is confirmed once, in finalizeTransaction.
    if(!await this.requestConfirmation('Start the online payment of '+peso(total)+' for this sale?',{title:'Start Payment',confirmLabel:'Start Payment'}))return;
    if(generation!==(this.cartGeneration||0)||actor!==this.state.authenticatedUser||this.checkoutInFlight)return;
    const uuid=this.checkoutUuid||(this.checkoutUuid="TXN-"+crypto.randomUUID().replace(/-/g,"").slice(0,26));
    this.checkoutInFlight=true;
    this.setState({paymentState:"processing"});
    return this.authPost((window.KITA_AUTH&&window.KITA_AUTH.paymongoUrl)||"/api/payments/paymongo/checkout",{
      uuid,...this.discountApprovalPayload(),
      cashier:this.currentUser().name,
      total,
      provider:this.state.ewalletProvider,
      items:[{name:"KITA purchase",qty:1,amount:total}],
      stockItems:this.state.cart.map(l=>({productId:l.productId,qty:l.qty,manualLookupQty:l.manualQty||0,...((l.unitBarcodes||[]).length?{unitBarcodes:l.unitBarcodes.slice(0,l.qty)}:{}),overridden:!!l.overridden,...(l.overridden?{overrideUnitPrice:l.unitPrice,overrideReason:l.overrideReason}:{})})),
    }).then(response=>{
      if(!response.checkoutUrl) throw new Error("PayMongo did not return a checkout URL.");
      window.location.assign(response.checkoutUrl);
    }).catch(error=>{
      if(error.body?.retryable)this.checkoutUuid=null;
      this.setState({paymentState:"idle",discountManagerPin:""});
      this.toast(error.message,"error");
    }).finally(()=>{this.checkoutInFlight=false;});
  };
  tickReservation=()=>{ if(this.state.paymentState!=="pending") return; if(this.state.reservationSeconds<=0){ this.setState({paymentState:"timeout"}); this.toast("Reservation expired — stock released.","error"); return; }
    setTimeout(()=>{ this.setState(s=>({reservationSeconds:s.reservationSeconds-1})); this.tickReservation(); },1000); };
  retryPayment=()=>{ this.setState({paymentState:"idle"}); setTimeout(this.startPayment,50); };
  switchToCash=()=>this.setState({paymentMethod:"cash",paymentState:"idle"});
  cancelPayment=()=>this.setState({paymentState:"cancelled"});
  toggleCommit=()=>this.setState(s=>({commitOpen:!s.commitOpen}));
  finalizeTransaction=async()=>{
    if(this.checkoutInFlight) return;
    const totals=this.computeTotals();
    const tendered=this.cashTendered(totals.grandTotal);
    if(tendered===null)return;
    if(!await this.requestConfirmation('Complete this sale of '+peso(totals.grandTotal)+' paid by '+(this.state.paymentMethod==="cash"?'cash':this.state.ewalletProvider)+'?',{title:'Complete Sale',confirmLabel:'Complete Sale'}))return;
    if(this.checkoutInFlight) return;
    this.checkoutInFlight=true;
    this.setState({paymentState:"processing"});
    const uuid=this.checkoutUuid||(this.checkoutUuid="TXN-"+crypto.randomUUID().replace(/-/g,"").slice(0,26));
    const refCodes={"QR Ph":"QR-"};
    const result={ uuid,date:new Date().toISOString().slice(0,10),cashier:this.currentUser().name,cart:[...this.state.cart],totals,
      paymentMode: this.state.paymentMethod==="cash"?"Cash":this.state.ewalletProvider,
      tendered, paid:totals.grandTotal, change:Math.max(0,tendered-totals.grandTotal),
      referenceNo: this.state.paymentMethod==="cash"?null:(refCodes[this.state.ewalletProvider]||"RF-")+Math.floor(70000000+Math.random()*9999999),
      status:"Unused", discountType:this.discountApprovalPayload().discountType,seniorApplied:this.state.seniorApplied, employeeDiscount:this.state.employeeDiscount };

    return this.authPost((window.KITA_AUTH&&window.KITA_AUTH.transactionUrl)||"/api/transactions",{
      ...this.discountApprovalPayload(),
      items:result.cart.map(l=>({productId:l.productId,qty:l.qty,manualLookupQty:l.manualQty||0,...((l.unitBarcodes||[]).length?{unitBarcodes:l.unitBarcodes.slice(0,l.qty)}:{}),overridden:!!l.overridden,...(l.overridden?{overrideUnitPrice:l.unitPrice,overrideReason:l.overrideReason}:{})})),
      uuid:result.uuid,status:result.status,cashier:result.cashier,total:Number(result.totals.grandTotal.toFixed(2)),
      paymentMode:result.paymentMode,tendered:result.tendered,paid:result.paid,change:result.change,referenceNo:result.referenceNo,
    }).then(response=>{
      const saved=response.transaction;
      result.transactionNumber=saved.transactionNumber;
      Object.assign(result,{date:saved.date,cashier:saved.cashier,total:saved.total,status:saved.status,paid:saved.paid,tendered:saved.tendered,change:saved.change,referenceNo:saved.referenceNo});
      result.discountType=saved.discountType;result.cart=result.cart.map(line=>({...line,...saved.lines?.find(l=>String(l.productId)===String(line.productId))}));
      result.totals={...result.totals,subtotal:saved.subtotal,discount:saved.discountAmount,promotionDiscount:saved.promotionDiscount,customerDiscount:saved.customerDiscount,overrideDiscount:saved.overrideDiscount,grandTotal:saved.total};
      this.setState(s=>({transactionResult:result,paymentState:"paid",productsLocal:(s.productsLocal||s.data?.PRODUCTS||[]).map(p=>{
        const sold=result.cart.find(l=>l.productId===p.id);
        return sold?{...p,stock:Math.max(0,p.stock-sold.qty),sellableStock:Math.max(0,this.sellableStock(p)-sold.qty)}:p;
      })}));
      this.loadCashShift();
      this.toast("Sale saved and inventory updated.");
      this.reloadCatalog().catch(()=>this.toast("Sale saved. Refresh the page to reload inventory.","warn"));
    }).catch(error=>{
      this.setState({paymentState:"idle",transactionResult:null});
      this.toast(error.message,"error");
      this.reloadCatalog().catch(()=>{});
    }).finally(()=>{ this.checkoutInFlight=false; this.setState({discountManagerPin:""}); });
  };
  newSale=()=>{this.cartGeneration=(this.cartGeneration||0)+1;this.resetCheckoutChecks();this.checkoutUuid=null;this.setState({cart:[],seniorApplied:false,seniorInfo:null,employeeDiscount:false,paymentState:"idle",tendered:"",transactionResult:null,lateWebhook:false,discountManagerId:"",discountManagerPin:""});};
  discountNeedsApproval=()=>this.computeTotals().discount>0 || this.state.cart.some(l=>l.overridden);
  discountApprovalPayload=()=>({discountType:this.state.employeeDiscount?"employee":this.state.seniorApplied?(this.state.seniorInfo?.type==='pwd'?'pwd':'senior'):"none",discount_manager_id:this.state.discountManagerId||null,discount_manager_pin:this.state.discountManagerPin||null});
  buildDiscountApproval(){
    const h=React.createElement;
    return h("div",{key:"discount-approval",style:{marginTop:12}},[
      h("p",{key:"note",style:{fontSize:12}},"Manager approval is required before payment. The manager must personally enter their PIN."),
      h("select",{key:"manager","aria-label":"Discount approving manager","data-field":"discountManager",value:this.state.discountManagerId||"",onChange:e=>this.setState({discountManagerId:e.target.value,discountManagerPin:""}),style:{width:"100%",padding:10,marginBottom:8}},[
        h("option",{key:"empty",value:""},"Select approving manager"),
        ...(this.state.data.USERS?.manager||[]).filter(m=>m.status==="Active").map(m=>h("option",{key:m.id,value:m.id},m.name)),
      ]),
      h(PinInput,{key:"pin",inputMode:"numeric",maxLength:4,autoComplete:"off","aria-label":"Discount manager PIN","data-field":"discountPin",placeholder:"Manager 4-digit PIN",value:this.state.discountManagerPin||"",onChange:e=>this.setState({discountManagerPin:e.target.value}),style:{width:"100%",padding:10,marginBottom:8}}),
      this.state.cart.some(l=>l.overridden)?h('div',{key:'decline',className:'override-decline'},[
        h('input',{'aria-label':'Override decline reason','data-field':'declineReason',placeholder:'Reason for declining override',value:this.state.overrideDeclineReason||'',onChange:e=>this.setState({overrideDeclineReason:e.target.value})}),
        h('button',{type:'button',disabled:!!this.state.overrideDeclining,onClick:this.declinePriceOverride},'Decline Price Override')
      ]):null,

    ]);
  }

  declinePriceOverride=async()=>{
    if(this.overrideDeclining||this.checkoutInFlight||this.state.paymentState==='processing')return;
    const items=this.state.cart.filter(l=>l.overridden).map(l=>({productId:l.productId,qty:l.qty}));
    const generation=this.cartGeneration||0,actor=this.state.authenticatedUser;
    markFields([['declineReason',this.state.overrideDeclineReason?.trim()?'':'Reason is required.']]);
    if(!items.length||!this.state.overrideDeclineReason?.trim()){this.toast('Enter a reason for declining the override.','error');return;}
    if(!await this.requestConfirmation('Decline the price override request? The reason you entered will be recorded.',{title:'Decline Override',confirmLabel:'Decline',danger:true}))return;
    if(this.overrideDeclining)return;
    this.overrideDeclining=true;this.setState({overrideDeclining:true});
    try{
      const result=await this.authPost('/api/price-overrides/decline',{requestKey:crypto.randomUUID(),manager_id:this.state.discountManagerId,manager_pin:this.state.discountManagerPin,reason:this.state.overrideDeclineReason,items});
      if(generation===(this.cartGeneration||0)&&actor===this.state.authenticatedUser){this.setState(s=>({cart:s.cart.map(l=>l.overridden?{...l,unitPrice:l.originalPrice,overridden:false,overrideReason:'',overrideApprover:''}:l),discountManagerPin:'',overrideDeclineReason:''}));this.toast(result.message);}
    }catch(e){this.toast(e.message,'error');}finally{this.overrideDeclining=false;this.setState({overrideDeclining:false});}
  };

  saveExpiryWindow=async()=>{
    const days=Number(this.state.expiryAlertDays??this.state.data?.EXPIRY_ALERT_DAYS??30);
    if(!await this.requestConfirmation('Change the near-expiry alert window to '+days+' day(s)?',{title:'Save Expiry Window',confirmLabel:'Save'}))return;
    try{const r=await this.authPost('/api/inventory/expiry-settings',{days},'PATCH');await this.reloadCatalog();this.setState({expiryDays:days});this.toast(r.message);}catch(e){this.toast(e.message,'error');}
  };
  buildExpirySettings(){
    const h=React.createElement;
    return h('div',{className:'purchase-filters'},[h('label',null,['Notification Window (days)',h('input',{type:'number',min:0,max:365,value:this.state.expiryAlertDays??this.state.data?.EXPIRY_ALERT_DAYS??30,onChange:e=>this.setState({expiryAlertDays:e.target.value})})]),btn('Save Alert Window',this.saveExpiryWindow)]);
  }
  // Where the stock of each product in a batch went, in totals by kind of movement (not per transaction).
  buildBatchMovement(items){
    const h=React.createElement,total=key=>items.reduce((sum,b)=>sum+Number(b.movement?.[key]||0),0);
    const columns=[['Received','received'],['Sold','sold'],['Returned to Stock','returnedToStock'],['Written Off','writtenOff'],['Disposed','disposed'],['Returned to Supplier','supplierReturned'],['Transferred','transferred'],['Other Adjustments','other'],['On Hand','onHand']];
    return h('section',{className:'batch-movement','aria-label':'Batch movement'},[
      h('h3',null,'Batch Movement'),
      table(['Product Name',...columns.map(([label])=>label)],[...items.map(b=>tr([td(b.name),...columns.map(([,key])=>td(Number(b.movement?.[key]||0).toLocaleString('en-PH')))],b.id)),...(items.length>1?[tr([td('All products',{fontWeight:700}),...columns.map(([,key])=>td(total(key).toLocaleString('en-PH'),{fontWeight:700}))],'total')]:[])]),
      h('p',{className:'report-filter-hint'},'Totals for this batch by kind of movement. Individual transactions are not listed. Stock that was sold and later returned counts under both Sold and Returned to Stock.')
    ]);
  }
  buildRecallTrace(){
    const h=React.createElement;
    const batches=this.state.inventoryWorkflows?.batches||[];
    const search=(this.state.recallSearch||'').trim().toLowerCase();
    const suggestions=search?[...new Set(batches.flatMap(b=>[b.batchNumber,b.lotNumber].filter(Boolean)))].filter(number=>number.toLowerCase().includes(search)).slice(0,12):[];
    return h('div',{className:'sa-panel'},[h('h3',null,'Find a Batch'),
      h('input',{'aria-label':'Batch or lot number',list:'recall-batch-suggestions',placeholder:'Search batch or lot number',style:{width:'100%',maxWidth:600},value:this.state.recallSearch||'',onChange:e=>this.setState({recallSearch:e.target.value})}),
      h('datalist',{id:'recall-batch-suggestions'},suggestions.map(number=>h('option',{key:number,value:number})))]);
  }

  saveSupplierContact=async()=>{
    if(this.contactSaving)return;
    const f=this.state.supplierContactForm;if(!f)return;
    const checks=[['contactDate','Contact date'],['person','Contact person'],['notes','Discussion'],['outcome','Outcome']].map(([key,label])=>['contact-'+key,String(f[key]||'').trim()?'':label+' is required.']);
    markFields(checks);if(checks.some(c=>c[1]))return;
    if(!await this.requestConfirmation('Save this supplier contact record?',{title:'Save Supplier Contact',confirmLabel:'Save'}))return;
    if(this.contactSaving)return;
    this.contactSaving=true;
    try{const r=await this.authPost('/api/receipts/'+encodeURIComponent(f.receiptId)+'/supplier-contacts',f);this.setState({supplierContactForm:null});await this.reloadPurchasing();this.toast(r.message);}catch(e){this.toast(e.message,'error');}finally{this.contactSaving=false;}
  };
  buildSupplierContacts(orders){
    const h=React.createElement,f=this.state.supplierContactForm;
    const receipts=orders.flatMap(o=>(o.receipts||[]).filter(r=>r.discrepancy).map(r=>({...r,poId:o.id})));
    const field=(key,label,type='text')=>h('label',{className:'field-group'},[label,h('input',{type,'data-field':'contact-'+key,value:f[key]||'',max:type==='date'?this.state.data?.BUSINESS_DATE:undefined,onChange:e=>this.setState({supplierContactForm:{...f,[key]:e.target.value,requestKey:crypto.randomUUID()}})})]);
    return h('div',{className:'sa-panel'},[h('h3',null,'Supplier Follow-up for Delivery Discrepancies'),
      this.recordTable('supplier-followups',['PO No.','Receiving No.','Discrepancy','Contact History','Actions'],receipts.map(r=>tr([td(r.poId),td(r.deliveryReference||r.id),td(r.discrepancyType),td((r.contacts||[]).map(c=>h('p',{key:c.id},`${c.contactDate} | ${c.channel} | ${c.person}: ${c.notes} / Outcome: ${c.outcome} (recorded by ${c.actor})`))),td(btn('Record Contact',()=>this.setState({supplierContactForm:{receiptId:r.id,requestKey:crypto.randomUUID(),contactDate:this.state.data.BUSINESS_DATE,channel:'Phone',person:'',notes:'',outcome:''}})))],r.id))),
      f?h('div',{className:'purchase-filters'},[field('contactDate','Contact Date *','date'),field('person','Supplier Contact Person *'),h('label',null,['Channel',h('select',{value:f.channel,onChange:e=>this.setState({supplierContactForm:{...f,channel:e.target.value,requestKey:crypto.randomUUID()}})},['Phone','Email','In person','Message'].map(v=>h('option',{key:v,value:v},v)))]),field('notes','Discussion / Missing Items *'),field('outcome','Agreed Action / Outcome *'),btn('Save Contact',this.saveSupplierContact,'primary'),btn('Cancel',()=>this.setState({supplierContactForm:null}))]):null]);
  }

  // ---- Refunds / Exchanges / Voids ----
  setRefundLookup=e=>this.setState({refundLookup:e.target.value});
  doRefundLookup=()=>{ const {data,refundLookup}=this.state; if(!data) return;
    if(!this.checkFields([['refundLookup',String(refundLookup||'').trim()?'':'Transaction number is required.']]))return;
    const wanted=refundLookup.trim().toLowerCase(),t=data.TRANSACTIONS.find(tt=>[tt.transactionNumber,tt.uuid].some(v=>String(v||'').toLowerCase()===wanted));
    if(!t){ this.setState({refundError:"No transaction found matching that number.",refundTxn:null}); return; }
    if(!["Unused","Paid","Partially Refunded"].includes(t.status)){ this.setState({refundError:`Cannot refund — this transaction is already ${statusLabel(transactionStatus(t))}${t.refundDate?" ("+t.refundDate+")":""}.`,refundTxn:null}); return; }
    this.setState({refundTxn:t,refundAction:"",refundQuantities:{},refundRestock:true,providerRefundId:"",returnRequestKey:null,approvalManagerId:"",refundError:"",refundClass:"",refundSelectedLines:[],approvalPin:"",approvalResult:"",exchangeTransaction:null,exchangeReceiptOpen:false,exchangeReplacement:"",exchangeTendered:""});
  };
  viewRecentTransaction=number=>()=>this.setState({refundLookup:number},this.doRefundLookup);
  closeRefundView=()=>{if(this.approvalBusy)return;this.setState({refundTxn:null,refundAction:"",approvalManagerId:"",approvalPin:"",approvalResult:"",refundError:""});};
  recentRefundable(){
    const active=this.state.refundTab||'All';
    const rows=(this.state.data?.TRANSACTIONS||[]).filter(t=>["Unused","Paid","Partially Refunded"].includes(t.status)&&(active==='All'||t.paymentMode===active))
      .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(transactionNo(b)).localeCompare(String(transactionNo(a)))).slice(0,10)
      .map(t=>tr([td(transactionNo(t)),td(t.date),td(t.paymentMode),td(badge(transactionStatus(t))),td(peso(t.total)),
        td(React.createElement("button",{type:"button",className:"kita-button","aria-label":"View "+transactionNo(t),onClick:this.viewRecentTransaction(transactionNo(t))},"View"))],t.uuid));
    return React.createElement("div",{key:"recent",style:{marginTop:16}},[
      React.createElement("h3",{key:"title"},"Recent Transactions"),
      React.createElement('div',{key:'tabs',className:'inventory-view-tabs',role:'group','aria-label':'Payment type'},['All','Cash','QR Ph'].map(tab=>React.createElement('button',{key:tab,type:'button',className:'kita-button kita-button--'+(tab===active?'primary':'ghost'),'data-action-tone':tab===active?'blue':'outline','aria-pressed':tab===active,onClick:()=>this.setState({refundTab:tab})},tab))),
      rows.length?this.recordTable("refundRecent",["Transaction No.","Date","Payment","Status","Amount","Actions"],rows,{externalSearch:true}):card(active==='All'?"No transactions can be refunded, exchanged, or voided yet.":"No "+active+" transactions yet."),
    ]);
  }
  setRefundClass=cls=>()=>this.setState({refundClass:cls});
  processRefund=()=>this.submitManagerAction("refund");
  chooseRefundAction=action=>{ if(this.approvalBusy) return; this.setState({refundAction:action,returnRequestKey:null,refundQuantities:{},refundClass:"",approvalManagerId:"",approvalPin:"",exchangeReplacement:"",exchangeTendered:"",refundRestock:true,refundError:""}); };
  submitManagerAction=async action=>{
    if(!action || action!==this.state.refundAction) return;
    if(this.approvalBusy || !this.state.refundTxn) return;
    {const m=this.state,lines=action==="refund"?(m.refundTxn.lines||[]):[],qty=l=>String(m.refundQuantities?.[l.productId]??'').trim(),none=!lines.some(l=>Number(qty(l))>0);
    markFields([...lines.map((l,i)=>['refundQty-'+l.productId,qty(l)!==''&&(!/^\d+$/.test(qty(l))||Number(qty(l))>l.qty-l.refundedQty)?'Enter 0 to '+(l.qty-l.refundedQty)+'.':none&&i===0?'Enter a quantity to refund.':'']),
      ['refundClass',String(m.refundClass||'').trim()?'':'Reason is required.'],['exchangeReplacement',action!=='exchange'||m.exchangeReplacement?'':'Select a replacement.'],['approvalManagerId',m.approvalManagerId?'':'Select the approving manager.'],['approvalPin',/^\d{4}$/.test(m.approvalPin||'')?'':'Enter the 4-digit PIN.']]);}
    if(action==="refund"&&Object.values(this.state.refundQuantities||{}).some(qty=>String(qty).trim()!==""&&(!/^\d+$/.test(String(qty))||!Number.isSafeInteger(Number(qty))))){this.setState({refundError:"Refund quantities must be whole numbers and cannot be negative."});return;}
    const returnItems=action==="refund"?Object.entries(this.state.refundQuantities||{}).filter(([id,qty])=>Number(qty)>0).map(([id,qty])=>({productId:Number(id),qty:Number(qty)})):null;
    if(action==="refund"&&(!returnItems.length||returnItems.some(l=>!Number.isInteger(l.qty)))){this.setState({refundError:"Enter a positive whole refund quantity for at least one item."});return;}
    if(returnItems?.some(item=>{const line=(this.state.refundTxn.lines||[]).find(l=>Number(l.productId)===item.productId);return !line||item.qty>line.qty-line.refundedQty;})){this.setState({refundError:"Refund quantity exceeds the remaining purchased quantity."});return;}
    if(!await this.requestConfirmation('Submit this '+action+' for transaction '+this.state.refundTxn.uuid+'? This uses the manager approval PIN you entered and cannot be undone.',{title:action.charAt(0).toUpperCase()+action.slice(1)+' Transaction',confirmLabel:'Submit '+action.charAt(0).toUpperCase()+action.slice(1),danger:action==='void'}))return;
    if(this.approvalBusy)return;
    const requestKey=this.state.returnRequestKey||crypto.randomUUID();this.setState({returnRequestKey:requestKey});
    this.approvalBusy=true;
    this.authPost(`/api/transactions/${encodeURIComponent(this.state.refundTxn.uuid)}`,{
      action,request_key:requestKey,...(returnItems?{items:returnItems}:{}),...(action==="exchange"?{restock:this.state.refundRestock!==false}:{}),provider_refund_id:this.state.providerRefundId||null,manager_id:this.state.approvalManagerId||"",manager_pin:this.state.approvalPin||"",
      ...(action==="exchange"?{exchange_tendered:this.state.exchangeTendered||0}:{}),reason:this.state.refundClass||"",...(action==="refund"?{refund_classification:this.state.refundClass||""}:{}),replacement_product_id:action==="exchange"?this.state.exchangeReplacement:null,
    },"PATCH").then(res=>{
      this.loadCashShift();
      this.setState(s=>({refundTxn:{...s.refundTxn,status:res.status,closedAs:res.status==='Closed'?(action==='void'?'Voided':'Exchanged'):null,refundDate:res.refundDate,lines:res.lines,refundedAmount:res.refundedAmount},refundQuantities:{},returnRequestKey:null,approvalPin:"",refundError:"",approvalResult:res.message,exchangeTransaction:res.replacementTransaction||null,exchangeReceiptOpen:false}));
      this.toast(res.message);
      this.reloadCatalog().catch(()=>{});
    }).catch(error=>this.setState({refundError:error.message,approvalPin:""})).finally(()=>{this.approvalBusy=false;});
  };
  setExchangeReplacement=e=>this.setState({exchangeReplacement:e.target.value,exchangeTendered:"",returnRequestKey:null});
  saveManagerPin=async()=>{
    const pin=this.state.newApprovalPin||'',again=this.state.confirmApprovalPin||'';
    const checks=[['newApprovalPin',/^\d{4}$/.test(pin)?'':'Enter exactly 4 digits.'],['confirmApprovalPin',!again?'Confirm the new PIN.':again!==pin?'PINs do not match.':'']];
    markFields(checks);if(checks.some(c=>c[1]))return;
    if(!await this.requestConfirmation('Change your manager approval PIN? The new PIN will be required for refunds, voids and overrides.',{title:'Change Approval PIN',confirmLabel:'Change PIN'}))return;
    this.authPost("/manager/approval-pin",{pin:this.state.newApprovalPin||"",pin_confirmation:this.state.confirmApprovalPin||"",current_pin:this.state.currentApprovalPin||null})
      .then(res=>{this.setState({newApprovalPin:"",confirmApprovalPin:"",currentApprovalPin:""});this.toast(res.message);})
      .catch(error=>this.toast(error.message,"error"));
  };
  openPinReset=async()=>{this.setState({pinResetOpen:true,pinResetSent:'',pinResetCode:'',pinResetNew:'',pinResetConfirm:'',pinResetBusy:true});try{const res=await this.authPost('/manager/approval-pin/code',{});this.setState({pinResetSent:res.message,pinResetBusy:false});}catch(e){this.setState({pinResetBusy:false,pinResetOpen:false});this.toast(e.message,'error');}};
  submitPinReset=async()=>{const s=this.state;const checks=[['pinResetCode',/^\d{6}$/.test(s.pinResetCode)?'':'Enter the 6-digit code.'],['pinResetNew',/^\d{4}$/.test(s.pinResetNew)?'':'Enter exactly 4 digits.'],['pinResetConfirm',s.pinResetConfirm!==s.pinResetNew?'PINs do not match.':'']];markFields(checks);if(checks.some(c=>c[1]))return;if(!await this.requestConfirmation('Reset your manager approval PIN with the new PIN you entered?',{title:'Reset Approval PIN',confirmLabel:'Reset PIN'}))return;this.setState({pinResetBusy:true});try{const res=await this.authPost('/manager/approval-pin/reset',{code:s.pinResetCode,pin:s.pinResetNew,pin_confirmation:s.pinResetConfirm});this.setState({pinResetOpen:false,pinResetBusy:false,pinResetCode:'',pinResetNew:'',pinResetConfirm:''});this.toast(res.message);}catch(e){this.setState({pinResetBusy:false});this.toast(e.message,'error');}};
  buildPinResetDialog(){
    const h=React.createElement,s=this.state;if(!s.pinResetOpen)return null;
    const input=(key,label,props={})=>h('label',{key,className:'field-group'},[label,h(key==='pinResetCode'?'input':PinInput,{type:'password',inputMode:'numeric','data-field':key,autoComplete:'off',value:s[key],onChange:e=>this.setState({[key]:e.target.value.replace(/\D/g,'')}),...props})]);
    return h('div',{className:'cash-modal-backdrop',onKeyDown:e=>{if(e.key==='Escape')this.setState({pinResetOpen:false});}},h('div',{role:'dialog','aria-modal':true,'aria-label':'Reset approval PIN',className:'cash-modal'},[
      h('h3',{key:'t'},'Reset approval PIN'),
      h('div',{key:'b',className:'cash-modal-body'},[
        h('p',{key:'m',className:'cash-modal-note'},s.pinResetBusy&&!s.pinResetSent?'Sending code...':(s.pinResetSent||'Request a code to continue.')+' It expires in 5 minutes.'),
        input('pinResetCode','Email code *',{maxLength:6,placeholder:'000000'}),
        input('pinResetNew','New 4-digit PIN *',{maxLength:4}),
        input('pinResetConfirm','Confirm new PIN *',{maxLength:4}),
      ]),
      h('div',{key:'a',className:'cash-modal-actions'},[
        h('button',{key:'r',type:'button',className:'kita-button',disabled:s.pinResetBusy,onClick:this.openPinReset},'Resend code'),
        h('button',{key:'c',type:'button',className:'kita-button',onClick:()=>this.setState({pinResetOpen:false})},'Cancel'),
        h('button',{key:'s',type:'button',className:'primary-button',disabled:s.pinResetBusy,onClick:this.submitPinReset},'Save new PIN'),
      ]),
    ]));
  }
  buildManagerPin(){
    return card([
      React.createElement("h3",{key:"title"},"Manager approval PIN"),
      React.createElement("p",{key:"help"},"Set your 4-digit PIN for approving discounts, refunds, voids, and exchanges. Enter your current PIN when changing it."),
      React.createElement("div",{className:"control-grid"},[["currentApprovalPin","Current PIN (leave blank for first setup)"],["newApprovalPin","New 4-digit PIN *"],["confirmApprovalPin","Confirm new PIN *"]].map(([field,label])=>React.createElement("label",{key:field,className:"field-group"},[React.createElement("span",{className:"form-label"},label),React.createElement(PinInput,{inputMode:"numeric",maxLength:4,"aria-label":label,"data-field":field,value:this.state[field]||"",onChange:e=>this.setState({[field]:e.target.value.replace(/\D/g,"")}),style:{padding:10,width:"100%"}})]))),
      btn("Save Approval PIN",this.saveManagerPin,"primary"),btn("Forgot PIN?",this.openPinReset),this.buildPinResetDialog(),
    ],{marginBottom:16});
  }

  // ---- Manager: Request Purchase (3 tabs) ----
  removeReqLine=i=>()=>this.setState(s=>({newReqCart:s.newReqCart.filter((_,idx)=>idx!==i)}));
  setApprovalNote=(reqId)=>e=>this.setState(s=>({approvalNoteDraft:{...s.approvalNoteDraft,[reqId]:e.target.value}}));
  reloadNotifications=async(append=false)=>{
    if(!this.state.role||this.notificationsBusy)return;
    const actor=this.state.authenticatedUser;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    this.notificationsBusy=true;this.setState({notificationLoading:true,notificationError:''});
    try{
      const response=await this.sessionFetch('/api/notifications'+(append&&this.state.notificationNext?'?before='+this.state.notificationNext:''),{headers:{Accept:'application/json'},credentials:'same-origin',signal:controller.signal});
      const body=await response.json();this.handleSessionResponse(response,body);
      if(!response.ok)throw new Error(body.message||'Unable to load notifications.');
      if(this.state.authenticatedUser!==actor||!this.state.role)return;
      this.setState(s=>({mgrNotificationsLocal:append?[...(s.mgrNotificationsLocal||[]),...body.notifications]:body.notifications,notificationUnread:body.unread_count,notificationNext:body.next_before}));
    }catch(error){if(this.state.authenticatedUser===actor)this.setState({notificationError:error.name==='AbortError'?'Notifications took too long to load. Please retry.':error.message});}
    finally{clearTimeout(timer);this.notificationsBusy=false;this.setState({notificationLoading:false});}
  };
  pushMgrNotification=()=>this.reloadNotifications();
  toggleMgrNotif=()=>this.setState(s=>({mgrNotifOpen:!s.mgrNotifOpen}),()=>{if(this.state.mgrNotifOpen)this.reloadNotifications();});
  markAllNotifications=async()=>{
    try{await this.authPost('/api/notifications/read-all',{},'PATCH');await this.reloadNotifications();}
    catch(error){this.setState({notificationError:error.message});}
  };
  loadMoreNotifications=()=>this.reloadNotifications(true);
  retryNotifications=()=>this.reloadNotifications();
  closeNotifications=()=>this.setState({mgrNotifOpen:false});
  openMgrNotification=n=>async()=>{
    try{
      await this.authPost(`/api/notifications/${n.id}/read`,{},'PATCH');
      this.setState({mgrNotifOpen:false});
      if(n.screen){
        await this.goScreen(n.screen)();
        if(n.screen==='admReports'&&n.subject){this.setState({reportFilters:{type:'sales'},reportFilterOpen:null});await this.generateReport();this.setTableView('generated-report',{query:n.subject,page:1});}
        if(['mgrRequestView','admPurchasedOrders'].includes(n.screen))this.setState({purchaseRequestDetail:n.recordId});
        if(n.screen==='mgrInventory'){const expiry=['Expired stock','Stock expiring soon'].includes(n.type);const item=['Registered item','Updated item'].includes(n.type);this.setState({invTab:expiry?'expiry':item?'table':'adjustments'});if(item&&n.search)this.setTableView('inventory-balance',{query:n.search,page:1});if(expiry)await this.loadInventoryWorkflows();}
        if(['mgrInventory','admInventoryApprovals'].includes(n.screen))await this.reloadCatalog();
      }
      await this.reloadNotifications();
    }catch(error){this.setState({notificationError:error.message});}
  };

  // ---- Manager/Admin generic ----
  setInvTab=tab=>()=>{if(tab==='ledger'){this.openInventoryView('movements');return;}this.setState({invTab:tab,inventoryHistoryOpen:false});if(['writeoffs','recall','reconciliation','expiry'].includes(tab))this.loadInventoryWorkflows();};
  openSupplierDetail=id=>()=>this.setState({supplierDetailId:id,supplierDetailTab:'performance',supplierBalanceDetail:null});
  closeSupplierDetail=()=>this.setState({supplierDetailId:null});
  approveAdjustment=id=>async()=>{ const a=(this.state.adjustmentsLocal||[]).find(x=>x.id===id),p=(this.state.data?.PRODUCTS||[]).find(x=>String(x.id)===String(a?.productId)),stock=Number(p?.stockOnHand??p?.stock); if(!await this.requestConfirmation('Approve this adjustment'+(p?' for '+this.productLabel(p)+'? Stock on hand will change from '+stock+' to '+(stock+Number(a.qtyChange))+'.':'? Stock will change immediately.'),{title:'Approve Adjustment'}))return; this.authPost(`/api/inventory/adjustments/${encodeURIComponent(id)}`,{status:"Approved"},"PATCH").then(()=>{ this.setState(s=>({adjustmentsLocal:s.adjustmentsLocal.map(a=>a.id===id?{...a,status:"Approved"}:a)})); this.reloadCatalog().catch(()=>{}); this.pushMgrNotification("Adjustment Approved",`Inventory Adjustment ${id} was Approved by Admin`,"Standard",null); }).catch(error=>this.toast("Adjustment approval could not be saved: "+error.message,"error")); };
  rejectAdjustment=id=>async()=>{ if(!await this.requestConfirmation('Reject adjustment '+id+'? The stock will not change.',{title:'Reject Adjustment',confirmLabel:'Reject',danger:true}))return; this.authPost(`/api/inventory/adjustments/${encodeURIComponent(id)}`,{status:"Rejected"},"PATCH").then(()=>{ this.setState(s=>({adjustmentsLocal:s.adjustmentsLocal.map(a=>a.id===id?{...a,status:"Rejected"}:a)})); this.pushMgrNotification("Adjustment Rejected",`Inventory Adjustment ${id} was Rejected by Admin`,"Critical",null); }).catch(error=>this.toast("Adjustment rejection could not be saved: "+error.message,"error")); };
  setNewAdjField=field=>e=>this.setState(s=>({newAdjForm:{...s.newAdjForm,[field]:e.target.value}}));
  submitAdjustment=async()=>{
    const f=this.state.newAdjForm,q=Number(f.qtyChange);
    markFields([['adjProduct',f.productId?'':'Select a product.'],['adjQty',Number.isInteger(q)&&q>0?'':'Enter a whole quantity above zero.'],['adjComment',f.comment.trim()?'':'Comment is required.']]);
    if(!f.productId||!Number.isInteger(q)||q<=0||!f.comment.trim()||!f.reason.trim()){this.toast("Select an item, positive whole quantity, reason, and comment.","error");return;}
    if(!await this.requestConfirmation('Submit this adjustment of '+q+' unit(s) ('+f.reason+')? It will wait for Admin approval.',{title:'Submit Adjustment',confirmLabel:'Submit'}))return;
    this.authPost("/api/inventory/adjustments",{productId:Number(f.productId),qtyChange:-q,reason:f.reason,comment:f.comment})
      .then(res=>{this.setState({newAdjForm:{productId:"",qtyChange:"",reason:"Shrinkage",comment:""}});this.toast(res.message);return this.reloadCatalog();}).catch(error=>this.toast(error.message,"error"));
  };
  requestConfirmation=(message,{title='Confirm Action',reason=false,confirmLabel='Confirm',danger=false,notice=false}={})=>{
    if(this.confirmationResolve)return Promise.resolve(false);
    this.confirmationFocus=typeof document!=='undefined'?document.activeElement:null;
    return new Promise(resolve=>{this.confirmationResolve=resolve;this.setState({confirmation:{title,message,reason,confirmLabel,danger,notice},confirmationReason:'',confirmationError:''});});
  };
  // A message with one OK button, for things the user is not allowed to do.
  showNotice=(message,title='Not Allowed')=>this.requestConfirmation(message,{title,notice:true});
  finishConfirmation=accepted=>{
    const dialog=this.state.confirmation;
    const reason=(this.state.confirmationReason||'').trim();
    if(accepted&&dialog?.reason&&!reason){this.setState({confirmationError:'Enter a reason before confirming.'});return;}
    const resolve=this.confirmationResolve;this.confirmationResolve=null;
    this.setState({confirmation:null,confirmationError:''},()=>this.confirmationFocus?.focus?.());
    resolve?.(accepted?(dialog?.reason?reason:true):false);
  };
  // One "View" button per row; its popup holds the record's details and actions.
  viewButton(key,title,fields,actions){
    (this.rowViews=this.rowViews||{})[key]={title,fields,actions:actions.filter(Boolean)};
    return React.createElement('div',{className:'row-action-buttons'},[btn('View',()=>this.setState({rowView:key}))]);
  }
  buildRowView(){
    const h=React.createElement,view=this.state.rowView&&this.rowViews?.[this.state.rowView];if(!view)return null;
    const close=()=>this.setState({rowView:null});
    return h('dialog',{key:'row-view',className:'purchase-details-dialog row-view-dialog','aria-label':view.title,ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('h2',{key:'title',tabIndex:-1,autoFocus:true},view.title),
      h('dl',{key:'fields',className:'row-view-fields'},view.fields.map(([label,value])=>h('div',{key:label},[h('dt',null,label),h('dd',null,value===0?0:value||'Not recorded')]))),
      h('button',{key:'close',type:'button',className:'popup-x-source',onClick:close},'Close'),
      h('footer',{key:'actions',className:'dialog-actions'},view.actions.map(([label,run,tone])=>h('button',{key:label,type:'button',className:'kita-button kita-button--'+(tone||'ghost'),'data-action-tone':tone==='danger'?'red':tone==='primary'?'blue':'outline',onClick:()=>this.setState({rowView:null},run)},label)))]);
  }
  // Summary after closing a shift; printing is a choice, so the cashier stays in KITA.
  buildClosedShift(){
    const shift=this.state.closedShift;if(!shift)return null;
    const h=React.createElement,close=()=>this.setState({closedShift:null});
    const difference=Math.round((Number(shift.counted_cash)-Number(shift.expected_cash))*100)/100;
    return h('dialog',{key:'closed-shift',className:'purchase-details-dialog row-view-dialog','aria-label':'Shift closed',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('h2',{key:'t'},'Shift closed'),
      h('dl',{key:'facts',className:'closed-shift'},[['Starting cash',peso(shift.opening_cash)],['Expected cash',peso(shift.expected_cash)],['Counted cash',peso(shift.counted_cash)],
        ['Difference',h('span',{className:difference?'is-off':'is-even'},peso(difference)+(difference?(difference>0?' (excess)':' (shortage)'):''))]].map(([label,value])=>h('div',{key:label},[h('dt',{key:'t'},label),h('dd',{key:'d'},value)]))),
      h('div',{key:'acts',className:'cash-modal-actions'},[
        h('button',{key:'print',type:'button',className:'kita-button','data-action-tone':'outline',onClick:()=>window.open('/api/cashier-shifts/'+shift.id+'/report','_blank','noopener')},'Print Summary'),
        h('button',{key:'done',type:'button',className:'primary-button',onClick:close},'Done'),
      ]),
    ]);
  }
  buildConfirmation(){
    const h=React.createElement,d=this.state.confirmation;if(!d)return null;
    if(d.notice)return h('dialog',{className:'purchase-details-dialog confirmation-dialog confirmation-dialog--notice','aria-labelledby':'confirmation-title','aria-describedby':'confirmation-message',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();this.finishConfirmation(true);}},[h('h2',{id:'confirmation-title'},d.title),h('p',{id:'confirmation-message'},d.message),h('footer',{className:'dialog-actions'},[h('button',{type:'button',className:'kita-button kita-button--primary',autoFocus:true,onClick:()=>this.finishConfirmation(true)},'OK')])]);
    return h('dialog',{className:'purchase-details-dialog confirmation-dialog','aria-labelledby':'confirmation-title','aria-describedby':'confirmation-message',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();this.finishConfirmation(false);}},[
      h('h2',{id:'confirmation-title'},d.title),h('p',{id:'confirmation-message'},d.message),
      d.reason?h('label',{className:'field-group'},['Reason *',h('textarea',{maxLength:2000,value:this.state.confirmationReason||'',onChange:e=>this.setState({confirmationReason:e.target.value,confirmationError:''})})]):null,
      this.state.confirmationError?h('p',{role:'alert',className:'form-error'},this.state.confirmationError):null,
      h('footer',{className:'dialog-actions'},[h('button',{type:'button',className:'kita-button',autoFocus:true,onClick:()=>this.finishConfirmation(false)},'Cancel'),h('button',{type:'button',...(d.danger||/archive|deactivate|cancel remaining|removal|recall|delete|reject|void|^end |close this cash/i.test(d.title+' '+d.message)&&!/reactivate|release recall|leave/i.test(d.title+' '+d.message)?{className:'kita-button kita-button--danger','data-action-tone':'red'}:{className:'kita-button kita-button--primary'}),onClick:()=>this.finishConfirmation(true)},d.confirmLabel||'Confirm')])]);
  }
  openCashierModal=(mode,cashier)=>this.openAcctModal(mode==="add"?"create":"edit",cashier);
  closeCashierModal=this.closeAcctModal;

  setPriceEditTarget=(productId,field)=>()=>{ const p=this.state.productsLocal.find(pp=>pp.id===productId); this.setState({priceEditOpen:true,priceEditTarget:{productId,field},priceEditValue:String(p[field]),priceEditReason:""}); };
  closePriceEdit=()=>this.setState({priceEditOpen:false,priceEditTarget:null});
  setPriceEditValue=e=>this.setState({priceEditValue:e.target.value});
  setPriceEditReason=e=>this.setState({priceEditReason:e.target.value});
  savePriceEdit=async()=>{
    const {priceEditTarget:t,priceEditValue,priceEditReason}=this.state;
    markFields([['priceValue',this.validAmount(priceEditValue)&&(t.field!=='price'||Number(priceEditValue)>0)?'':'Enter a valid price.'],['priceReason',priceEditReason.trim()?'':'Reason is required.']]);
    if(!priceEditReason.trim()||!this.validAmount(priceEditValue)||(t.field==='price'&&Number(priceEditValue)<=0)){this.toast("Enter a positive unit price and a reason.","error");return;}
    const p=this.state.productsLocal.find(p=>p.id===t.productId);
    if(!await this.requestConfirmation('Change the '+(t.field==='price'?'Selling Price':'Unit Cost')+' of '+this.productLabel(p)+' from '+peso(p[t.field])+' to '+peso(Number(priceEditValue))+'?',{title:'Change Price',confirmLabel:'Save'}))return;
    this.authPost(`/api/products/${p.id}`,{...p,[t.field]:Number(priceEditValue),reason:priceEditReason},"PATCH")
      .then(()=>{this.setState({priceEditOpen:false});this.toast("Price saved.");return this.reloadCatalog();}).catch(error=>this.toast(error.message,"error"));
  };
  openAddDamage=()=>this.setState({addDamageOpen:true,addDamageForm:{productId:"",qty:1},damagePickerOpen:false,damagePickerSearch:""});
  closeAddDamage=()=>this.setState({addDamageOpen:false});
  setAddDamageField=field=>e=>this.setState(s=>({addDamageForm:{...s.addDamageForm,[field]:e.target.value}}));
  toggleDamagePicker=()=>this.setState(s=>({damagePickerOpen:!s.damagePickerOpen,damagePickerSearch:""}));
  setDamagePickerSearch=e=>this.setState({damagePickerSearch:e.target.value});
  selectDamageProduct=id=>()=>this.setState(s=>({addDamageForm:{...s.addDamageForm,productId:id},damagePickerOpen:false}));
  stepDamageQty=delta=>()=>this.setState(s=>({addDamageForm:{...s.addDamageForm,qty:Math.max(1,(parseInt(s.addDamageForm.qty,10)||1)+delta)}}));
  confirmAddDamage=async()=>{
    const {productId,qty}=this.state.addDamageForm,q=Number(qty);
    if(!productId||!Number.isInteger(q)||q<=0){this.toast("Select a product and enter a positive whole quantity.","error");return;}
    if(!await this.requestConfirmation('Report '+q+' damaged unit(s)? This submits an adjustment for Admin approval.',{title:'Report Damage',confirmLabel:'Submit',danger:true}))return;
    this.authPost("/api/inventory/adjustments",{productId:Number(productId),qtyChange:-q,reason:"Damaged",comment:"Damaged item reported from inventory"})
      .then(()=>{this.setState({addDamageOpen:false});this.toast("Damage adjustment submitted for Admin approval.");return this.reloadCatalog();}).catch(error=>this.toast(error.message,"error"));
  };
  printApprovedPO=productId=>()=>{
    const order=this.state.purchaseData?.orders.find(o=>o.receipts.length&&o.lines.some(l=>l.productId===productId));
    if(order){window.open(`/purchase-orders/${encodeURIComponent(order.id)}/report`,'_blank','noopener');return;}
    this.setState({screen:'mgrPurchaseHistory'});this.reloadPurchasing().catch(()=>{});this.toast('Open a recorded delivery from Receiving History to print its report.');
  };
  openCategoryModal=()=>this.setState({categoryModalOpen:true,categoryEditing:false,categoryForm:{name:"",status:"Active",classification:""},categoryError:""});
  editCategory=c=>()=>this.setState({categoryModalOpen:true,categoryEditing:true,categoryForm:{...c},categoryOriginalName:c.name,categoryError:""});
  closeCategoryModal=()=>{if(!this.categoryBusy)this.setState({categoryModalOpen:false});};
  setCategoryField=field=>e=>this.setState(s=>({categoryForm:{...s.categoryForm,[field]:e.target.value},categoryError:""}));
  saveCategory=async()=>{
    if(this.categoryBusy)return;
    const f=this.state.categoryForm;
    markFields([['categoryName',(f.name||'').trim()?'':'Category name is required.'],['categoryClass',["Perishable","Non-Perishable"].includes(f.classification)?'':'Select a classification.']]);
    if(!(f.name||"").trim()||!["Perishable","Non-Perishable"].includes(f.classification)){this.setState({categoryError:"Enter a category name and classification."});return;}
    if(!await this.requestConfirmation((this.state.categoryEditing?'Save the changes to category ':'Add category ')+(f.name||'').trim()+'?',{title:this.state.categoryEditing?'Save Category':'Add Category',confirmLabel:this.state.categoryEditing?'Save':'Add'}))return;
    if(this.categoryBusy)return;
    this.categoryBusy=true;
    try{
      const original=this.state.categoryEditing?this.state.categoryOriginalName:null;
      const response=await this.authPost(original?`/api/categories/${encodeURIComponent(original)}`:"/api/categories",f,original?"PATCH":"POST");
      const category=response.category;
      this.setState(s=>({categoryModalOpen:false,categoryForm:{...s.categoryForm,...category},categoryError:'',
        categoriesLocal:[...(s.categoriesLocal||[]).filter(c=>c.name!==category.name&&c.name!==original),category],
        data:{...s.data,CATEGORIES:[...(s.data.CATEGORIES||[]).filter(c=>c.name!==category.name&&c.name!==original),category],SUBCATEGORIES:(s.data.SUBCATEGORIES||[]).map(c=>c.category===original?{...c,category:category.name}:c)},
        ...(!s.categoryEditing?{regCategory:category.name,...(!original?{regSubcategoryId:""}:{})}:{})}));
      this.toast("Category saved.");
      await this.reloadCatalog().catch(()=>this.toast("Category saved, but the catalog could not refresh. Reload the page.","warn"));
    }catch(error){this.setState({categoryError:error.message});}finally{this.categoryBusy=false;}
  };
  setArchiveTab=tab=>()=>this.setState({archiveTab:tab,archiveChecked:{}});
  toggleArchiveCheck=key=>()=>this.setState(s=>({archiveChecked:{...s.archiveChecked,[key]:!s.archiveChecked[key]}}));
  archiveAction=async(action,kind,ids)=>{
    if(this.archiveBusy)return;
    if(!ids.length){this.toast('Select at least one row.','error');return;}
    if(action==='archive'&&!await this.requestConfirmation('Archive '+ids.length+' '+(kind==='products'?'product(s)':kind==='suppliers'?'supplier(s)':'category record(s)')+'? Records remain available in Archive and can be restored.',{title:'Archive Records'}))return;
    if(this.archiveBusy)return;
    this.archiveBusy=true;this.setState({archiveSaving:true});
    try{const result=await this.authPost('/api/inventory/workflows/archive',{action,kind,ids});
      await this.reloadCatalog();this.setState({archiveChecked:{},archiveConfirmOpen:false,supMgrSelected:{},invSelected:{}});this.toast(result.message);
    }catch(error){this.toast(error.message,'error');}finally{this.archiveBusy=false;this.setState({archiveSaving:false});}
  };
  restoreArchived=()=>this.archiveAction('restore',this.state.archiveTab==='items'?'products':this.state.archiveTab,Object.keys(this.state.archiveChecked).filter(k=>this.state.archiveChecked[k]));
  openArchiveConfirm=()=>{ const count=Object.values(this.state.archiveChecked).filter(Boolean).length; if(count===0){ this.toast("Select at least one row.","error"); return; } this.setState({archiveConfirmOpen:true}); };
  closeArchiveConfirm=()=>this.setState({archiveConfirmOpen:false});
  deletePermanently=()=>this.archiveAction('delete',this.state.archiveTab==='items'?'products':this.state.archiveTab,Object.keys(this.state.archiveChecked).filter(k=>this.state.archiveChecked[k]));
  toggleInvSelect=id=>()=>this.setState(s=>({invSelected:{...s.invSelected,[id]:!s.invSelected[id]}}));
  moveInvSelectedToArchive=()=>this.archiveAction('archive','products',Object.keys(this.state.invSelected||{}).filter(k=>this.state.invSelected[k]));
  toggleCatSelect=name=>()=>this.setState(s=>({catSelected:{...s.catSelected,[name]:!s.catSelected[name]}}));
  moveCatSelectedToArchive=async()=>{ const names=Object.keys(this.state.catSelected).filter(k=>this.state.catSelected[k]);
    if(!names.length){ this.toast("Select at least one category.","error"); return; }
    if(!await this.requestConfirmation('Archive '+names.length+' categor'+(names.length===1?'y':'ies')+'? Records remain available in Archive.',{title:'Archive Categories',confirmLabel:'Archive',danger:true}))return;
    this.authPost('/api/inventory/workflows/archive',{kind:'categories',ids:names}).then(r=>{this.setState({catSelected:{}});this.toast(r.message);return this.reloadCatalog();}).catch(e=>this.toast(e.message,'error'));
  };
  // ---- Manager Supplier module ----
  goSupMgrList=()=>this.setState({supMgrScreen:"list",supMgrDetailId:null});
  setSupMgrSearch=e=>this.setState({supMgrSearch:e.target.value});
  toggleSupMgrSelect=id=>()=>this.setState(s=>({supMgrSelected:{...s.supMgrSelected,[id]:!s.supMgrSelected[id]}}));
  moveSupMgrSelectedToArchive=()=>{ const ids=Object.keys(this.state.supMgrSelected).filter(k=>this.state.supMgrSelected[k]);
    if(!ids.length){ this.toast("Select at least one supplier.","error"); return; }
    return this.archiveAction('archive','suppliers',ids);
  };
  openSupMgrModal=(sup)=>()=>this.setState({supMgrModalOpen:true,supMgrForm:sup?{...sup,categories:[...(sup.categories||[])]}:{id:null,name:"",address:"",contact:"",phone:"",email:"",category:"",status:"Active",notes:"",categories:[]}});
  closeSupMgrModal=()=>this.setState({supMgrModalOpen:false});
  toggleSupMgrFormCategory=name=>()=>this.setState(s=>{const list=s.supMgrForm.categories||[];return {supMgrForm:{...s.supMgrForm,categories:list.includes(name)?list.filter(c=>c!==name):[...list,name]}};});
  setSupMgrFormField=field=>e=>this.setState(s=>({supMgrForm:{...s.supMgrForm,[field]:e.target.value}}));
  saveSupMgrForm=async()=>{
    if(this.supplierSaving)return;
    const f=this.state.supMgrForm;
    const badEmail=!!String(f.email||'').trim()&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.email).trim());
    markFields([['sup-name',f.name.trim()?'':'Supplier name is required.'],['sup-email',badEmail?'Enter a valid email.':'']]);
    if(!f.name.trim()){this.toast('Supplier name is required.','error');return;}
    if(!await this.requestConfirmation((f.id?'Save the changes to supplier ':'Add supplier ')+f.name.trim()+'?',{title:f.id?'Save Supplier':'Add Supplier',confirmLabel:f.id?'Save':'Add'}))return;
    if(this.supplierSaving)return;
    this.supplierSaving=true;
    try{
      const payload=Object.fromEntries(['name','contact','phone','email','address','notes'].map(key=>[key,f[key]||'']));
      payload.categories=f.categories||[];
      const result=await this.authPost('/api/suppliers'+(f.id?'/'+f.id:''),payload,f.id?'PATCH':'POST');
      await this.reloadCatalog();
      this.setState({supMgrModalOpen:false,supMgrScreen:'detail',supMgrDetailId:Number(result.supplier.id)});
      this.toast(result.message);
    }catch(e){this.toast(e.message,'error');}finally{this.supplierSaving=false;}
  };
  openSupMgrDetail=id=>()=>this.setState({supMgrScreen:"detail",supMgrDetailId:id,supMgrDetailTab:"products",supplierBalanceDetail:null});
  setSupMgrDetailTab=tab=>()=>{this.setState({supMgrDetailTab:tab,supplierBalanceDetail:null});if(tab==='balance')this.loadSupplierAccounts();if(tab==='movement')this.loadSupplierMovement(this.state.supMgrDetailId);};
  openSupMgrProductPicker=()=>this.setState({supMgrProductPickerOpen:true,supMgrProductSearch:"",supMgrProductChecked:{}});
  closeSupMgrProductPicker=()=>this.setState({supMgrProductPickerOpen:false});
  setSupMgrProductSearch=e=>this.setState({supMgrProductSearch:e.target.value});
  toggleSupMgrProductCheck=id=>()=>this.setState(s=>({supMgrProductChecked:{...s.supMgrProductChecked,[id]:!s.supMgrProductChecked[id]}}));
  persistSupplierProducts=async(supplierId,products)=>{
    if(this.supplierSaving)return;
    const supplier=this.state.suppliersLocal.find(s=>s.id===supplierId);if(!supplier)return;
    if(!await this.requestConfirmation('Save the changes to the products of '+supplier.name+'?',{title:'Save Supplier Products',confirmLabel:'Save'})){try{await this.reloadCatalog();}catch(e){}this.setState({supMgrProductPickerOpen:false});return;}
    if(this.supplierSaving)return;
    this.supplierSaving=true;
    try{await this.authPost('/api/suppliers/'+supplierId,{...supplier,products},'PATCH');await this.reloadCatalog();this.setState({supMgrProductPickerOpen:false});this.toast('Supplier products saved.');}
    catch(e){this.toast(e.message,'error');}finally{this.supplierSaving=false;}
  };
  addSupMgrSelectedProducts=()=>{
    const s=this.state,sp=s.suppliersLocal.find(v=>v.id===s.supMgrDetailId),ids=Object.keys(s.supMgrProductChecked).filter(k=>s.supMgrProductChecked[k]).map(Number);
    if(!ids.length||!sp)return;
    const existing=new Set(sp.products.map(p=>p.productId));
    return this.persistSupplierProducts(sp.id,[...sp.products,...ids.filter(id=>!existing.has(id)).map(id=>({productId:id,costPrice:this.supplierCostFor(sp.id,id)??Number(s.productsLocal.find(p=>p.id===id)?.unitPrice||0),preferred:false}))]);
  };
  removeSupMgrProduct=(supplierId,productId)=>()=>this.persistSupplierProducts(supplierId,this.state.suppliersLocal.find(s=>s.id===supplierId).products.filter(p=>p.productId!==productId));
  setSupMgrProductCost=(supplierId,productId)=>e=>{const value=e.target.value;this.setState(s=>({suppliersLocal:s.suppliersLocal.map(sp=>sp.id!==supplierId?sp:{...sp,products:sp.products.map(p=>p.productId!==productId?p:{...p,costPrice:value})})}));};
  saveSupMgrProductCosts=supplierId=>()=>this.persistSupplierProducts(supplierId,this.state.suppliersLocal.find(s=>s.id===supplierId).products.map(p=>({...p,costPrice:Number(p.costPrice)})));
  toggleSupMgrPreferred=(supplierId,productId)=>()=>this.persistSupplierProducts(supplierId,this.state.suppliersLocal.find(s=>s.id===supplierId).products.map(p=>p.productId!==productId?p:{...p,preferred:!p.preferred}));
  // ---- Admin: Manage Accounts ----
  openAcctModal=(mode,acct)=>()=>this.setState({acctModalOpen:true,acctModalMode:mode,acctError:"",acctForm:acct?{...acct,password:""}:{id:null,username:"",email:"",name:"",role:this.state.role==="superadmin"?"admin":this.state.role==="admin"?"manager":"cashier",password:"",status:"Active"}});
  closeAcctModal=()=>this.setState({acctModalOpen:false,acctError:""});
  setAcctField=field=>e=>this.setState(s=>({acctForm:{...s.acctForm,[field]:e.target.value},acctError:""}));
  saveAccount=async()=>{
    if(this.accountBusy) return;
    const f=this.state.acctForm,creating=this.state.acctModalMode==="create";
    markFields([['acct-first_name',(f.first_name||'').trim()?'':'First name is required.'],['acct-last_name',(f.last_name||'').trim()?'':'Last name is required.'],['acct-email',/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email||'')?'':f.email?'Enter a valid email.':'Email is required.']]);
    if(!(f.first_name||"").trim()||!(f.last_name||"").trim()||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email||"")){
      this.setState({acctError:"Enter first name, last name, and a valid email."});return;
    }
    const original=(this.state.accountsLocal||[]).find(a=>a.id===f.id&&a.role===f.role);
    const statusChanged=!creating&&original&&original.status!==f.status;
    if(statusChanged&&!await this.confirmAccountStatus(f))return;
    if(!statusChanged&&!await this.requestConfirmation(creating?'Create a '+f.role+' account for '+f.email+'? A setup email will be sent to this address.':'Save the changes to '+((f.first_name||'')+' '+(f.last_name||'')).trim()+'?',{title:creating?'Create Account':'Save Account',confirmLabel:creating?'Create':'Save'}))return;
    if(this.accountBusy)return;
    this.accountBusy=true;
    const payload={first_name:f.first_name,last_name:f.last_name,email:f.email,...(this.state.role==="superadmin"?{}:{username:f.username||null}),role:creating?(this.state.role==="manager"?"cashier":this.state.role==="admin"?"manager":"admin"):f.role,status:f.status,...(this.state.role==="superadmin"?{}:{schedule:f.schedule||null})};

    this.authPost(creating?"/api/accounts":`/api/accounts/${encodeURIComponent(f.role)}/${f.id}`,payload,creating?"POST":"PATCH")
      .then(res=>{this.setState({acctModalOpen:false,acctError:""});this.toast(res.message);if(this.state.role==="superadmin")this.reloadSaDashboard();return Promise.all([this.reloadAccounts(),this.reloadCatalog()]);})
      .catch(error=>{this.setState({acctError:error.message});if(/email/i.test(error.message))markFields([['acct-email',error.message]]);}).finally(()=>{this.accountBusy=false;});
  };
  // Registration + Promotions v7
  setRegProductMode=e=>{ const v=e.target.value; if(v==="__other__") this.setState({regProductMode:"other",regProductName:""}); else this.setState({regUnitDialog:null,regUnitDraft:"",minimumStockProduct:null,regProductMode:"select",regProductName:v}); };
  setRegOtherProductName=e=>this.setState({regOtherProductName:e.target.value});
  supplierCostFor=(supplierId,productId,data=this.state.data)=>{
    const sp=((data&&data.SUPPLIERS)||[]).find(v=>String(v.id)===String(supplierId));
    const linked=Number(sp&&(sp.products||[]).find(p=>p.productId===productId)?.costPrice);
    if(linked>0)return linked;
    const past=((data&&data.ITEM_REQUESTS)||[]).flatMap(q=>q.lines||[]).filter(l=>String(l.supplierId)===String(supplierId)&&l.productId===productId&&Number(l.unitCost)>0).pop();
    return past?Number(past.unitCost):undefined;
  };
  validAmount=value=>/^\d+(?:\.\d{1,2})?$/.test(String(value).trim()) && Number.isFinite(Number(value));
  registrationCost=(unitPrice,quantity)=>{
    const unit=Number(unitPrice),qty=Number(quantity);
    return String(unitPrice).trim()!=="" && String(quantity).trim()!=="" && Number.isFinite(unit) && unit>=0 && Number.isInteger(qty) && qty>=0 ? (Math.round(unit*qty*100)/100).toFixed(2) : "";
  };
  setRegField=field=>e=>{
    const value=e.target.value;
    this.setState(s=>{
      const next={...s,[field]:value};
      return {[field]:value,registrationError:"",registrationNotice:null,regSaved:false,...(field==="regCategory"?{regSubcategoryId:"",regBrandId:"",regSupplier:"",...(!s.regEditing?{regParentId:"",regVariantLabel:""}:{})}:{}),...(field==='regParentId'&&!value?{regVariantLabel:''}:{}),...(field==='regSubcategoryId'&&value&&(this.state.data?.BRANDS||[]).some(b=>String(b.id)===String(s.regBrandId)&&b.subcategoryId&&String(b.subcategoryId)!==String(value))?{regBrandId:''}:{}),...(["regUnitPrice","regQuantity"].includes(field)?{regCostPrice:this.registrationCost(next.regUnitPrice,next.regQuantity)}:{})};
    });
  };
  registrationDuplicate=()=>{
    const s=this.state,normalize=value=>String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase();
    if(s.regEditing||!normalize(s.regProductName))return null;
    return (s.productsLocal||s.data?.PRODUCTS||[]).find(p=>String(p.parentId||'')===String(s.regParentId||'')&&normalize(p.variantLabel)===normalize(s.regVariantLabel)&&normalize(p.name)===normalize(s.regProductName)&&String(p.brandId||'')===String(s.regBrandId||'')&&Number(p.size||0)===Number(s.regSize||0)&&normalize(p.sizeUnit)===normalize(s.regSizeUnit)&&normalize(p.stockUnit||p.unit)===normalize(s.regStockUnit));
  };
  suppliersForProduct=product=>(this.state.data?.SUPPLIERS||[]).filter(s=>s.status==='Active'&&!s.archivedAt&&(String(product?.supplierId)===String(s.id)||(s.products||[]).some(link=>String(link.productId)===String(product?.id))));
  suppliersForCategory=category=>{
    return (this.state.data?.SUPPLIERS||[]).filter(s=>s.status==='Active'&&!s.archivedAt);
  };
  saveRegistration=async()=>{
    if(this.registrationBusy)return;
    const requiredFields={regProductName:'Product Name',regCategory:'Category',regBrandId:'Brand',regSize:'Size',regSizeUnit:'Size Unit',regStockUnit:'Stock Unit',...(this.state.regParentId?{regVariantLabel:'Variant label'}:{}),...(this.state.regEditing?{regEditReason:'Reason for changes'}:{})};
    const missing=Object.entries(requiredFields).filter(([key])=>this.state[key]==null||String(this.state[key]).trim()==='').map(([,label])=>label);
    const value=key=>String(this.state[key]??'').trim(),size_=value('regSize');
    markFields(Object.entries(requiredFields).map(([key,label])=>[key,!value(key)?label+' is required.'
      :key==='regRetailPrice'&&(!this.validAmount(value(key))||Number(value(key))<=0)?'Enter a price greater than zero, up to two decimals.'
      :key==='regSize'&&(!/^\d+(?:\.\d{1,3})?$/.test(size_)||Number(size_)<=0)?'Enter a size greater than zero.':'']));
    if(missing.length){this.toast('Complete all required fields: '+missing.join(', ')+'.','error');return;}

    const {data,productsLocal,regProductName,regCategory,regSupplier,regScannedBarcode,regQuantity,regCostPrice,regUnitPrice,regRetailPrice,regBatch,regLot,regExpiry,regStockUnit,regStatus,regVatClass}=this.state;
    const duplicate=this.registrationDuplicate();
    if(duplicate){this.setState({registrationError:'This product already exists in inventory (Product ID '+duplicate.id+'). Use the existing product to receive stock or edit its details.'});return;}
    const name = regProductName.trim();
    if(!name||!regCategory){ this.toast("Product name and category are required.","error"); return; }
    const qty=this.state.regEditing?(productsLocal||data.PRODUCTS).find(p=>p.id===this.state.regEditing).stock:0;
    const retailPrice=regRetailPrice;
    const hasPrice=this.state.regEditing&&String(retailPrice??'').trim()!==''&&Number(retailPrice)>0;
    const price=hasPrice?Number(retailPrice):0;
    if(this.state.regEditing&&String(retailPrice??'').trim()!==''&&Number(retailPrice)>0&&!this.validAmount(retailPrice)){ this.toast("Enter a valid selling price with at most two decimal places.","error"); return; }
    const calculatedCost="0";
    if(calculatedCost===""){ this.toast("Enter a valid unit price to calculate cost price.","error"); return; }
    const cost=Number(calculatedCost);
    if(!regStockUnit){this.toast('Select a Stock Unit.','error');return;}
    const size=String(this.state.regSize??'').trim(),sizeUnit=this.state.regSizeUnit;
    if((size||sizeUnit)&&(!/^\d+(?:\.\d{1,3})?$/.test(size)||Number(size)<=0||!sizeUnit)){this.toast('Enter a positive size and select its measurement unit, or leave both blank.','error');return;}
    if(!/^\d+$/.test(String(this.state.regReorderLevel??0))){this.toast('Minimum Stock must be a whole number of zero or more.','error');return;}
    const existing=(productsLocal||data.PRODUCTS).find(p=>p.id===this.state.regEditing);
    const purchaseUnit=existing?.purchaseUnit||regStockUnit;
    const conversionFactor=existing?.conversionFactor??1;
    const catalog=productsLocal||data.PRODUCTS;
    const sku="";
    const barcode=this.state.regEditing?(existing?.barcode||null):null;
    const nextId=Math.max(0,...catalog.map(p=>Number(p.id)||0))+1;
    const supplier=(data.SUPPLIERS||[]).find(s=>s.name===regSupplier);
    const product={id:nextId,name,category:regCategory,vatClass:"VAT-Exempt",price,cost,stock:qty,minStock:0,unit:regStockUnit||"Piece",status:regStatus||"Active",batch:regBatch||"",lot:regLot||"",expiry:regExpiry||"",barcode,supplierId:supplier?supplier.id:regSupplier,parentId:null,variantLabel:"",purchaseUnit,stockUnit:regStockUnit||"Piece",conversionFactor,barcodeStatus:barcode?"Scanned":"Pending receiving",archivedAt:null,archivedBy:null,unitPrice:existing?.unitPrice??null};
    const editing=!!this.state.regEditing;if(!await this.requestConfirmation((editing?'Save the changes to ':'Register ')+'product '+name+'?',{title:editing?'Save Product':'Register Product',confirmLabel:editing?'Save':'Register'}))return;if(this.registrationBusy)return;this.registrationBusy=true;this.setState({registrationSaving:true,registrationError:"",registrationNotice:null});
    this.authPost("/api/products"+(this.state.regEditing?"/"+this.state.regEditing:""),{parentId:this.state.regParentId?Number(this.state.regParentId):null,variantLabel:this.state.regVariantLabel||'',reason:this.state.regEditReason||null,manufacturer:this.state.regManufacturer||null,description:this.state.regDescription||null,brandId:this.state.regBrandId||null,subcategoryId:this.state.regSubcategoryId||null,size:this.state.regSize||null,sizeUnit:this.state.regSizeUnit||null,name,category:regCategory,vatClass:"VAT-Exempt",...(hasPrice?{price}:{}),cost,stock:qty,purchaseUnit,stockUnit:regStockUnit,conversionFactor},this.state.regEditing?"PATCH":"POST").then(response=>{
      const savedProduct={...product,...response.product};
      this.setState({productsLocal:[...catalog.filter(p=>p.id!==savedProduct.id),savedProduct],regSaved:true,regSavedEdit:editing,regSku:String(response.product.id),regBarcode:barcode,regRegisteredQty:qty});
      if(editing&&this.state.regEditDialog)this.setState({...this.blankRegistration(),regEditDialog:false});
      this.reloadCatalog().then(()=>this.toast(editing?`"${name}" updated.`:`"${name}" registered and saved to the product catalog.`)).catch(()=>this.toast(`"${name}" saved, but the catalog could not refresh. Reload the page.` ,"warn"));
    }).catch(error=>this.setState({registrationError:(editing?"Product could not be updated: ":"Product could not be registered: ")+error.message})).finally(()=>{this.registrationBusy=false;this.setState({registrationSaving:false});});
  };
  setRegPrintQty=e=>this.setState({regPrintQty:Math.max(1,parseInt(e.target.value,10)||1)});
  printLabels=()=>this.toast(`Opening print-preview for ${this.state.regPrintQty} label(s).`);
  openPromoPicker=()=>this.setState({promoPickerOpen:true,promoPickerSearch:"",promoPickerChecked:Object.fromEntries(this.state.promoSelectedItems.filter(id=>this.canPickPromotionProduct(this.state.data.PRODUCTS.find(p=>String(p.id)===String(id)))).map(id=>[id,true]))});
  closePromoPicker=()=>this.setState({promoPickerOpen:false});
  setPromoPickerSearch=e=>this.setState({promoPickerSearch:e.target.value});
  togglePromoPickerCheck=id=>()=>{const p=this.state.data.PRODUCTS.find(p=>String(p.id)===String(id));if(!this.canPickPromotionProduct(p)){this.toast(this.promotionReason(p,this.state.promoType,this.promotionReferenceDate())||'Select available stock expiring within 30 days from the Near-Expiry list.','error');return;}this.setState(s=>({promoPickerChecked:{...s.promoPickerChecked,[id]:!s.promoPickerChecked[id]}}));};
  promotionReferenceDate=()=>[this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10),this.state.promoStartDate||''].sort().at(-1);
  confirmPromoPicker=()=>{ if(typeof document!=='undefined'){const el=document.querySelector('[data-field="promoItems"]');if(el)clearFieldError(el);} const ids=Object.keys(this.state.promoPickerChecked).filter(k=>this.state.promoPickerChecked[k]&&this.canPickPromotionProduct(this.state.data.PRODUCTS.find(p=>String(p.id)===k))).map(Number); this.setState({promoSelectedItems:ids,promoPickerOpen:false}); };
  removePromoSelectedItem=id=>()=>this.setState(s=>({promoSelectedItems:s.promoSelectedItems.filter(x=>x!==id)}));
  setPromoStartDate=e=>this.setState({promoStartDate:e.target.value});
  setPromoEndDate=e=>this.setState({promoEndDate:e.target.value});
  setPromoType=type=>()=>this.setState(s=>({promoType:type,promoSelectedItems:s.promoSelectedItems.filter(id=>this.canPickPromotionProduct(s.data.PRODUCTS.find(p=>String(p.id)===String(id)),type)),promoPickerChecked:{}}));
  setPromoOccasionName=e=>this.setState({promoOccasionName:e.target.value});
  setPromoCategory=e=>this.setState({promoCategory:e.target.value});
  setPromoDiscountPct=e=>this.setState({promoDiscountPct:e.target.value});
  resetPromoForm=()=>this.setState({promoSelectedItems:[],promoStartDate:"",promoEndDate:"",promoType:"Near-Expiry",promoOccasionName:"",promoCategory:"",promoDiscountPct:""});
  quickPromoFromNearExpiry=productId=>()=>{const p=this.state.data.PRODUCTS.find(p=>String(p.id)===String(productId));if(!this.nearExpiryPromotionProduct(p,this.state.data.BUSINESS_DATE)){this.toast('No available near-expiry stock for this product.','error');return;} this.setState({screen:"mgrPromotions",promoSelectedItems:[productId],promoType:"Near-Expiry",promoStartDate:this.state.data.BUSINESS_DATE,promoEndDate:this.state.data.BUSINESS_DATE,promoDiscountPct:""}); };
  quickPromoFromLeastSales=productId=>()=>{const p=this.state.data.PRODUCTS.find(p=>String(p.id)===String(productId)),reason=this.promotionReason(p,'Slow-Moving');if(reason){this.toast(reason,'error');return;} this.setState({screen:"mgrPromotions",promoSelectedItems:[productId],promoType:"Slow-Moving",promoStartDate:this.state.data.BUSINESS_DATE,promoEndDate:this.state.data.BUSINESS_DATE,promoDiscountPct:""}); };
  copyPromotion=promo=>()=>{ this.setState({promoSelectedItems:[...promo.productIds],promoType:promo.type,promoOccasionName:promo.occasionName||"",promoCategory:promo.category||"",promoDiscountPct:String(promo.discountPct),promoStartDate:"",promoEndDate:""}); this.toast("Promotion copied — set new dates and save."); };
  endPromotion=promo=>async()=>{
    if(this.promotionSaving)return;
    if(!await this.requestConfirmation('End "'+promo.name+'" now? Its discount stops at Checkout. The record stays in All Promotions.',{title:'End Promotion'}))return;
    this.promotionSaving=true;
    try{await this.authPost('/api/promotions/'+promo.id+'/end',{});await this.reloadCatalog();this.toast('Promotion ended.');}
    catch(e){this.toast(e.message,'error');}finally{this.promotionSaving=false;}
  };
  savePromotion=async()=>{
    if(this.promotionSaving)return;
    const {data,promoType,promoSelectedItems,promoCategory,promoStartDate,promoEndDate,promoDiscountPct,promoOccasionName,promotionsLocal}=this.state;
    const percent=parseFloat(promoDiscountPct);
    const today=data.BUSINESS_DATE,noItems=promoType!=='Category-Wide'&&!promoSelectedItems.length;
    markFields([['promoItems',noItems?'Select at least one item.':''],['promoStart',!promoStartDate?'Start date is required.':promoStartDate<today?'Start date cannot be in the past.':''],['promoEnd',!promoEndDate?'End date is required.':promoStartDate>promoEndDate?'End date is before the start date.':''],['promoPct',isNaN(percent)||percent<=0||percent>=100?'Enter more than 0 and below 100.':''],['promoCategory',promoType==='Category-Wide'&&!promoCategory?'Select a category.':'']]);
    if(promoStartDate&&promoStartDate<today){ this.toast("Start date cannot be in the past.","error"); return; }
    if(!promoStartDate||!promoEndDate||promoStartDate>promoEndDate){ this.toast("Pick a valid start/end date range.","error"); return; }
    const pct=parseFloat(promoDiscountPct); if(isNaN(pct)||pct<=0||pct>=100){ this.toast("Enter a valid discount percentage.","error"); return; }
    let productIds = promoType==="Category-Wide" ? data.PRODUCTS.filter(p=>p.category===promoCategory).map(p=>p.id) : promoSelectedItems;
    for(const id of productIds){const p=data.PRODUCTS.find(p=>String(p.id)===String(id)),reason=this.promotionReason(p,promoType,this.promotionReferenceDate());if(reason){this.toast((p?.name||'Product')+': '+reason,'error');return;}}
    if(!productIds.length){ this.toast(promoType==="Category-Wide"?"Select a category.":"Select at least one item.","error"); return; }
    for(const pid of productIds){ const p=data.PRODUCTS.find(pp=>pp.id===pid); const promoPrice=p.price*(1-pct/100);
      if(promoPrice<Number(p.unitPrice??p.cost)){ markFields([['promoPct','This discount sells below cost.']]); this.toast(`"${p.name}": this discount would sell below cost — ${peso(p.unitPrice??p.cost)} minimum.`,"error"); return; } }
    for(const pid of productIds){ const conflict=promotionsLocal.find(pr=>!pr.endedAt && pr.productIds.includes(pid) && !(promoEndDate<pr.startDate||promoStartDate>pr.endDate));
      if(conflict){ const p=data.PRODUCTS.find(pp=>pp.id===pid); markFields([[promoType==='Category-Wide'?'promoCategory':'promoItems','Overlaps an existing promotion.']]); this.toast(`Conflict: "${p.name}" already has an overlapping promotion "${conflict.name}".`,"error"); return; } }
    const name = promoType==="Category-Wide" ? promoCategory+" Category Promo" : promoType==="Seasonal" ? (promoOccasionName||"Seasonal Promo") : promoType+" Promo";
    if(!await this.requestConfirmation('Create the "'+name+'" promotion of '+pct+'% from '+promoStartDate+' to '+promoEndDate+'?',{title:'Create Promotion',confirmLabel:'Create'}))return;
    if(this.promotionSaving)return;
    this.promotionSaving=true;
    try{
      await this.authPost('/api/promotions',{name,productIds,type:promoType,discountPct:pct,startDate:promoStartDate,endDate:promoEndDate,occasionName:promoOccasionName||null,category:promoType==='Category-Wide'?promoCategory:null});
      await this.reloadCatalog();this.resetPromoForm();this.toast(`Promotion "${name}" saved.`);
    }catch(e){this.toast(e.message,'error');}finally{this.promotionSaving=false;}
  };
  setRepDateMode=e=>this.setState({repDateMode:e.target.value});
  setRepField=field=>e=>this.setState({[field]:e.target.value});
  openItemPicker=()=>this.setState({productPickerOpen:false,productPickerIndex:0,purchaseItemDraft:{},purchaseItemError:"",itemPickerOpen:true,purchaseSupplyCategory:"",itemPickerSearch:"",itemPickerFilterCategory:"",itemPickerSubcategoryId:"",itemPickerFilterSupplier:this.state.newReqCart.length?this.state.newReqSupplier||"":"",itemPickerChecked:{},itemPickerLowStockOnly:false});
  closeItemPicker=()=>this.setState({itemPickerOpen:false});
  setItemPickerSearch=e=>this.setState({itemPickerSearch:e.target.value});
  setItemPickerFilterCategory=e=>this.setState({itemPickerFilterCategory:e.target.value,itemPickerSubcategoryId:""});
  setItemPickerFilterSupplier=e=>this.setState({itemPickerFilterSupplier:e.target.value});
  toggleItemPickerLowStockOnly=()=>this.setState(s=>({itemPickerLowStockOnly:!s.itemPickerLowStockOnly}));
  toggleItemPickerCheck=productId=>()=>this.setState(s=>({itemPickerChecked:{...s.itemPickerChecked,[productId]:!s.itemPickerChecked[productId]}}));
  addSelectedToRequest=()=>{
    const {data,itemPickerChecked,itemPickerFilterSupplier}=this.state;
    const ids=Object.keys(itemPickerChecked).filter(id=>itemPickerChecked[id]);
    if(ids.length===0){ this.toast("Select at least one item.","error"); return; }
    const selected=data.PRODUCTS.filter(p=>ids.includes(String(p.id))&&p.status==='Active'&&!p.archivedAt);
    const supplierIds=[...new Set(selected.map(p=>String(p.supplierId||'')).filter(Boolean))];
    const supplierId=String(itemPickerFilterSupplier||this.state.newReqCart[0]?.supplierId||(supplierIds.length===1?supplierIds[0]:''));
    if(!supplierId||!data.SUPPLIERS.some(sp=>String(sp.id)===supplierId&&sp.status==='Active'&&!sp.archivedAt)){this.toast('Choose a supplier in Add Items. Each request uses one supplier.','error');return;}
    if(!itemPickerFilterSupplier&&selected.some(p=>String(p.supplierId||'')!==supplierId)){this.toast('Choose one supplier in Add Items before combining these products.','error');return;}
    if(this.state.newReqCart.length&&String(this.state.newReqSupplier||this.state.newReqCart[0].supplierId)!==supplierId){this.toast('This request already has a different supplier. Remove its items before choosing another supplier.','error');return;}
    const existingIds=new Set(this.state.newReqCart.map(l=>l.productId));
    const added=selected.filter(p=>!existingIds.has(p.id)).map(p=>({category:p.category,supplierId,productId:p.id,name:this.productLabel(p),qty:1,...(this.supplierCostFor(supplierId,p.id)!==undefined?{unitCost:this.supplierCostFor(supplierId,p.id)}:{})}));
    this.purchaseSubmissionKey=null;
    this.setState(s=>({newReqSupplier:supplierId,newReqCart:[...s.newReqCart.map(l=>ids.includes(String(l.productId))?{...l,qty:Number(l.qty)+1}:l),...added],itemPickerOpen:false}));
    this.toast(`${added.length} item(s) added to the request.`);
  };
  setReqCartQty=i=>e=>{ const val=e.target.value; this.setState(s=>({newReqCart:s.newReqCart.map((l,idx)=>idx===i?{...l,qty:val}:l)})); };
  setRequestUnitField=(i,field,value)=>{this.purchaseSubmissionKey=null;this.setState(s=>({newReqCart:s.newReqCart.map((l,n)=>n===i?{...l,[field]:value,...(field==='orderUnit'?{piecesPerBox:'',stockUnitsPerOrder:''}:{})}:l)}));};
  buildRequestUnit(line,index){
    const h=React.createElement,stockUnit=this.purchaseUnit(line),unit=line.orderUnit||stockUnit;
    const product=(this.state.data?.PRODUCTS||[]).find(p=>String(p.id)===String(line.productId));
    const options=[...new Set([stockUnit,product?.purchaseUnit,'Box','Case','Pack'].filter(Boolean))];
    const packaged=this.requestUsesPackage(line),factor=line.stockUnitsPerOrder??line.piecesPerBox??'';
    return h('div',{className:'request-unit-control'},[
      h('select',{'aria-label':'Purchase Unit for '+line.name,value:unit,onChange:e=>this.setRequestUnitField(index,'orderUnit',e.target.value)},options.map(value=>h('option',{key:value,value},value))),
      packaged?h('label',null,['Per '+unit,h('input',{'aria-label':'Pieces inside each '+unit+' for '+line.name,'data-field':'cart-pieces-'+index,type:'number',min:1,max:1000000,step:1,required:true,value:factor,onChange:e=>this.setRequestUnitField(index,'stockUnitsPerOrder',e.target.value)})]):null,
      packaged&&Number(factor)>0?h('small',null,line.qty+' '+unit+' × '+factor+' = '+Number(line.qty)*Number(factor)+' '+stockUnit):null
    ]);
  }
  toggleRolePerm=(mi,ri)=>()=>this.setState(s=>{ const grid=s.rolesMatrix.grid.map((row,i)=>i===mi?{...row,cells:row.cells.map((c,j)=>j===ri?(c?0:1):c)}:row); return {rolesMatrix:{...s.rolesMatrix,grid}}; });

  // ===================== SCREEN BUILDERS =====================
  buildPos(){
    const {data,cart,barcodeInput,scannerConnected,manualLookupOpen,manualSearch,seniorPwdOpen,seniorApplied,seniorInfo,seniorForm,employeeDiscount,
      overrideLine,overrideReason,overridePin,paymentMethod,ewalletProvider,tendered,paymentState,reservationSeconds,commitOpen,transactionResult}=this.state;
    if(!data) return card(loadingStatus("Loading catalog..."));
    if(['cashier','manager'].includes(this.state.role) && (!this.state.cashShiftLoaded||!this.state.cashShift))return this.buildCashShift(true);
    if(transactionResult) return this.buildTransactionView(transactionResult);
    const totals=this.computeTotals();
    const stockBusy=!!(this.state.stockSelectionPending||this.state.checkoutStockChecking||this.state.barcodeCatalogLookup),controlsBusy=stockBusy||paymentState==='processing'||!!this.checkoutInFlight;
    const priorityNote=employeeDiscount?"Employee discount: 10%.":seniorApplied?"Promotion discount applies first, followed by the selected 10% customer discount.":null;
    const cartRows=cart.map(l=>tr([
      td(React.createElement("div",null,[
        React.createElement("div",{key:"n",style:{fontWeight:700}},l.name),
        (()=>{const lp=(this.state.productsLocal||data.PRODUCTS).find(p=>p.id===l.productId);return l.qty>this.saleLimit(lp)?React.createElement("div",{key:"stock-warning",role:"alert",style:{color:COLORS.red}},lp&&this.saleLimit(lp)<this.sellableStock(lp)?this.priceLimitMessage(lp):"Requested quantity exceeds current sellable stock. Update or remove this item."):null;})(),
        l.manualQty?React.createElement("span",{key:"m",style:{fontSize:10,fontWeight:700,color:COLORS.blue,background:COLORS.blueBg,padding:"2px 6px",borderRadius:6,marginRight:6}},l.manualQty===l.qty?"Manual lookup":"Manual lookup "+l.manualQty+" / "+l.qty):null,
        l.overridden?React.createElement("span",{key:"o",title:`Approved by ${l.overrideApprover} — ${l.overrideReason}`,style:{fontSize:10,fontWeight:700,color:COLORS.amber,background:COLORS.amberBg,padding:"2px 6px",borderRadius:6,marginRight:6}},"Overridden"):null,
        (l.promo && !employeeDiscount && !seniorApplied)?React.createElement("span",{key:"p",style:{fontSize:10,fontWeight:700,color:COLORS.purple,background:COLORS.purpleBg,padding:"2px 6px",borderRadius:6}},"Promo: "+l.promo.name):null,
      ])),
      td(React.createElement("div",{className:"checkout-quantity-control",style:{display:"flex",alignItems:"center",gap:6,animation:l.pulse?"pulse .3s ease 2":"none"}},[
        React.createElement("button",{key:"m",onClick:this.stepQty(l.lineId,-1),disabled:controlsBusy,style:{width:24,height:24,borderRadius:6,border:"1px solid "+COLORS.border,background:"#fff",cursor:"pointer"}},"−"),
        React.createElement('div',{key:'q',className:'checkout-quantity-field'},[React.createElement('input',{type:'text',inputMode:'numeric',pattern:'[0-9]*',maxLength:7,'aria-label':'Quantity for '+l.name,'aria-invalid':!!this.state.quantityErrors?.[l.lineId],disabled:controlsBusy,value:this.state.quantityDrafts?.[l.lineId]??String(l.qty),onChange:this.setCartQuantityDraft(l.lineId),onBlur:e=>this.updateCartQuantity(l.lineId,e.target.value),onKeyDown:e=>{if(e.key==='Enter'){e.preventDefault();this.updateCartQuantity(l.lineId,e.target.value);}}}),this.state.quantityErrors?.[l.lineId]?React.createElement('small',{role:'alert'},this.state.quantityErrors[l.lineId]):null]),
        React.createElement("button",{key:"p",onClick:this.stepQty(l.lineId,1),disabled:controlsBusy,style:{width:24,height:24,borderRadius:6,border:"1px solid "+COLORS.border,background:"#fff",cursor:"pointer"}},"+"),
      ])),
      td(l.overridden?React.createElement("div",{style:{whiteSpace:"nowrap"}},[React.createElement("span",{key:"s",style:{textDecoration:"line-through",color:COLORS.textMuted,marginRight:6}},peso(l.originalPrice)),React.createElement("span",{key:"n",style:{color:COLORS.green}},peso(l.unitPrice))]):peso(l.unitPrice)),
      td((()=>{const a=this.checkoutLineAmounts(l),line=(a.base-a.promotionDiscount-a.overrideDiscount)/100,full=l.unitPrice*l.qty;return line<full?React.createElement("div",null,[React.createElement("span",{key:"s",style:{textDecoration:"line-through",color:COLORS.textMuted,marginRight:6,fontWeight:400}},peso(full)),React.createElement("span",{key:"n"},peso(line))]):peso(full);})(),{fontWeight:700}),
      td(React.createElement("div",{style:{display:"flex",gap:6}},[
        React.createElement("button",{key:"ov",onClick:this.openOverride(l.lineId),disabled:controlsBusy,style:{fontSize:11,fontWeight:700,color:COLORS.brand,background:"none",border:"none",cursor:"pointer"}},"Override"),
        React.createElement("button",{key:"rm",onClick:this.removeLine(l.lineId),disabled:controlsBusy,style:{fontSize:11,fontWeight:700,color:COLORS.red,background:"none",border:"none",cursor:"pointer"}},"Remove"),
      ])),
    ],l.lineId));
    const commitSteps=["Saving Sale","Updating Inventory","Recording Payment","Finishing"];
    return React.createElement("div",{className:"pos-layout",style:{display:"flex",flexDirection:"column",gap:16,maxWidth:1180,margin:"0 auto"}},[
      this.state.checkoutStockError?React.createElement('div',{className:'checkout-stock-error',role:'alert'},[React.createElement('p',null,this.state.checkoutStockError),React.createElement('p',null,'Your cart is preserved. Verify stock before adding products or completing the sale.'),React.createElement('button',{type:'button',className:'kita-button',disabled:controlsBusy,onClick:this.retryStockCheck},this.state.checkoutStockChecking?'Checking Stock...':'Retry Stock Check')]):null,
      this.state.stockSelectionPending?React.createElement('p',{role:'status','aria-live':'polite',className:'checkout-stock-status'},'Checking stock and adding products...'):null,
      this.state.stockAvailabilityError?React.createElement('p',{role:'alert'},'Live stock update failed. Each selection and checkout must pass a new stock check.'):null,
      React.createElement("div",{key:"left"},[
        card([
          React.createElement("div",{key:"t",style:{fontWeight:800,fontSize:16,marginBottom:4}},"1. Scan a product"),
          React.createElement("div",{key:"h",style:{fontSize:12,color:COLORS.textSoft,marginBottom:10}},"Scan the barcode or type it below, then press Enter or Add."),
          !scannerConnected?React.createElement("div",{key:"w",style:{background:COLORS.redBg,color:COLORS.red,padding:"8px 12px",borderRadius:8,fontSize:12,fontWeight:600,marginBottom:10}},"⚠ Scanner disconnected — use manual entry below."):null,
          React.createElement("div",{key:"row",style:{display:"flex",gap:8}},[
            React.createElement("input",{key:"i",autoFocus:true,disabled:!!this.state.checkoutStockChecking||paymentState==="processing",value:barcodeInput,onChange:this.setBarcodeInput,onKeyDown:this.onBarcodeKey,placeholder:"Scan or type barcode, then Enter...",style:{flex:1,padding:"12px 14px",border:"1px solid "+COLORS.border,borderRadius:8,fontFamily:"'JetBrains Mono',monospace",fontSize:14}}),
            React.createElement("button",{key:"add",onClick:()=>this.scanBarcode('button'),disabled:controlsBusy,style:{padding:"0 16px",background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},this.state.barcodeCatalogLookup?"Finding...":this.state.stockSelectionPending?"Adding...":"Add to Cart"),
          ]),
          React.createElement("button",{key:"ml",onClick:this.openManualLookup,disabled:controlsBusy,style:{marginTop:10,fontSize:12,fontWeight:700,color:COLORS.brand,background:"none",border:"none",cursor:"pointer"}},"Search Products"),
        ],{marginBottom:16}),
        card([React.createElement("div",{key:"t",style:{fontWeight:800,fontSize:16,marginBottom:10}},`2. Cart (${cart.length} item${cart.length!==1?"s":""})`),
          cart.length===0?React.createElement("div",{key:"e",style:{padding:"30px 0",textAlign:"center",color:COLORS.textMuted,fontSize:13}},"Scan an item to begin."):table(["Product Name","Quantity","Selling Price","Line Total","Actions"],cartRows)]),
      ]),
      React.createElement("div",{key:"right",className:"pos-payment-panel",style:{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:16}},[
        card([React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},"3. Discounts"),
          React.createElement("div",{key:"row",style:{display:"flex",flexDirection:"column",gap:8}},[
            React.createElement("label",{key:"emp",style:{display:"flex",alignItems:"center",gap:8,fontSize:13,fontWeight:600}},[React.createElement("input",{key:"cb",type:"checkbox",checked:employeeDiscount,onChange:this.toggleEmployeeDiscount}),"Employee Discount (10%)"]),
            seniorApplied?React.createElement("div",{key:"chip",style:{background:COLORS.greenBg,color:COLORS.green,padding:"8px 10px",borderRadius:8,fontSize:12,fontWeight:700,display:"flex",justifyContent:"space-between"}},[React.createElement("span",{key:"n"},`${seniorInfo?.type==='pwd'?'PWD':'Senior'} (10%): ${seniorInfo.name}`),React.createElement("span",{key:"x",onClick:this.removeSenior,style:{cursor:"pointer"}},"✕")])
              :React.createElement("button",{key:"btn",onClick:this.openSeniorPwd,style:{padding:"9px 10px",background:"#fff",border:"1px solid "+COLORS.border,borderRadius:8,fontWeight:700,fontSize:12,cursor:"pointer"}},"Apply Senior/PWD Discount"),
          ]),
          priorityNote?React.createElement("div",{key:"pn",style:{marginTop:8,fontSize:11,color:COLORS.textSoft,fontStyle:"italic"}},priorityNote):null,
          this.discountNeedsApproval()?this.buildDiscountApproval():null,
        ]),
        card([React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},"4. Summary"),
          ...[["Subtotal",totals.subtotal],["Promotion Discount",-totals.promotionDiscount],[employeeDiscount?"Employee Discount (10%)":seniorApplied?(seniorInfo?.type==='pwd'?"PWD Discount (10%)":"Senior Discount (10%)"):"Customer Discount",-totals.customerDiscount],["Price Override Discount",-totals.overrideDiscount],["VAT-Exempt Sales",totals.vatExempt]].filter(([label,value])=>!["Price Override Discount"].includes(label)||value!==0).map(([l,v],i)=>
            React.createElement("div",{key:i,style:{display:"flex",justifyContent:"space-between",fontSize:13,padding:"4px 0",color:v<0?COLORS.red:COLORS.textSoft}},[React.createElement("span",{key:"l"},l),React.createElement("span",{key:"v",style:{fontFamily:"'JetBrains Mono',monospace"}},peso(v))])),
          React.createElement("div",{key:"tot",style:{display:"flex",justifyContent:"space-between",fontSize:17,fontWeight:800,marginTop:10,paddingTop:10,borderTop:"1px solid "+COLORS.border}},[React.createElement("span",{key:"l"},"Total"),React.createElement("span",{key:"v",style:{fontFamily:"'JetBrains Mono',monospace"}},peso(totals.grandTotal))]),
        ]),
        card([React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},"5. Payment"),
          React.createElement("div",{key:"tog",style:{display:"flex",gap:6,marginBottom:10}},["cash","ewallet"].map(m=>React.createElement("button",{key:m,onClick:this.setPaymentMethod(m),style:{flex:1,padding:"9px 0",borderRadius:8,fontWeight:700,fontSize:12,cursor:"pointer",background:paymentMethod===m?COLORS.brand:"#fff",color:paymentMethod===m?"#fff":COLORS.text,border:"1px solid "+(paymentMethod===m?COLORS.brand:COLORS.border)}},m==="cash"?"Cash":"QR Ph"))),
          paymentMethod==="cash"?React.createElement("div",{key:"cash"},[
            React.createElement("input",{key:"i","data-field":"tendered",value:tendered,onChange:this.setTendered,placeholder:"Amount Received",type:"number",style:{width:"100%",padding:"9px 10px",border:"1px solid "+COLORS.border,borderRadius:8,fontSize:13,marginBottom:6}}),
            tendered?React.createElement("div",{key:"c",style:{fontSize:12,color:COLORS.textSoft}},`Change: ${peso(Math.max(0,(parseFloat(tendered)||0)-totals.grandTotal))}`):null,
          ]):React.createElement("div",{key:"ew",style:{fontSize:13,fontWeight:700,marginBottom:6}},"QR Ph payment"),
          paymentMethod==="ewallet" && ewalletProvider==="QR Ph"?React.createElement("div",{key:"qr-help",style:{fontSize:12,color:COLORS.textSoft,marginBottom:8}},"Open checkout to display a QR for "+peso(totals.grandTotal)+". Scan with a QR Ph-compatible wallet or banking app. Payment is confirmed automatically."):null,
          paymentState==="pending"?React.createElement("div",{key:"pend",style:{background:COLORS.amberBg,color:COLORS.amber,padding:"10px",borderRadius:8,fontSize:12,fontWeight:700,marginBottom:8,display:"flex",justifyContent:"space-between"}},[React.createElement("span",{key:"l"},"🔒 Stock reserved — Pending"),React.createElement("span",{key:"t",style:{fontFamily:"'JetBrains Mono',monospace"}},reservationSeconds+"s")]):null,
          paymentState==="processing"?React.createElement("div",{key:"proc",style:{background:COLORS.blueBg,color:COLORS.blue,padding:"10px",borderRadius:8,fontSize:12,fontWeight:700,marginBottom:8}},loadingStatus("Processing payment...")):null,
          paymentState==="authorized"?React.createElement("div",{key:"auth",style:{background:COLORS.blueBg,color:COLORS.blue,padding:"10px",borderRadius:8,fontSize:12,fontWeight:700,marginBottom:8}},"Authorized — finalizing…"):null,
          (paymentState==="failed"||paymentState==="timeout")?React.createElement("div",{key:"fail",style:{background:COLORS.redBg,color:COLORS.red,padding:"10px",borderRadius:8,fontSize:12,fontWeight:700,marginBottom:8}},[React.createElement("div",{key:"m"},paymentState==="timeout"?"Timed out — reservation released.":"Payment failed."),React.createElement("div",{key:"a",style:{display:"flex",gap:8,marginTop:6}},[btn("Retry",this.retryPayment),btn("Switch to Cash",this.switchToCash)])]):null,
          paymentState==="cancelled"?React.createElement("div",{key:"c",style:{background:COLORS.redBg,color:COLORS.red,padding:"10px",borderRadius:8,fontSize:12,fontWeight:700,marginBottom:8}},"Payment cancelled."):null,
          React.createElement("div",{key:"actions",style:{display:"flex",gap:8}},[
            (paymentState==="idle"||paymentState==="failed"||paymentState==="timeout"||paymentState==="cancelled")?React.createElement("button",{key:"pay",onClick:this.startPayment,disabled:controlsBusy||!!this.state.checkoutStockError||Object.values(this.state.quantityErrors||{}).some(Boolean)||!cart.length,"aria-busy":stockBusy,style:{flex:1,padding:"11px",background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:800,cursor:"pointer"}},this.state.checkoutStockChecking?"Checking Stock...":this.state.stockSelectionPending?"Adding Products...":"Complete Sale "+peso(totals.grandTotal)):null,
            (paymentState==="pending"||paymentState==="processing")?React.createElement("button",{key:"cancel",onClick:this.cancelPayment,style:{flex:1,padding:"11px",background:"#fff",border:"1px solid "+COLORS.border,borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"):null,
          ]),
        ]),
        card([React.createElement("div",{key:"t",onClick:this.toggleCommit,style:{fontWeight:800,cursor:"pointer",display:"flex",justifyContent:"space-between"}},[React.createElement("span",{key:"l"},"Transaction steps"),React.createElement("span",{key:"c"},commitOpen?"▲":"▼")]),
          commitOpen?React.createElement("div",{key:"body",style:{marginTop:10}},[
            ...commitSteps.map((s)=>React.createElement("div",{key:s,style:{display:"flex",alignItems:"center",gap:8,fontSize:12,padding:"4px 0",color:COLORS.text}},[React.createElement("span",{key:"d",style:{width:8,height:8,borderRadius:"50%",background:COLORS.green}}),React.createElement("span",{key:"l"},s)])),
          ]):null,
        ]),
      ]),
      manualLookupOpen?this.buildManualLookupModal():null,
      seniorPwdOpen?this.buildSeniorModal():null,
      overrideLine?this.buildOverrideModal():null,
    ]);
  }
  buildManualLookupModal(){
    const h=React.createElement;
    const {data,manualSearch,manualCategory=""}=this.state;
    const catalog=this.state.productsLocal||data.PRODUCTS;
    const brands=data.BRANDS||[];
    if(this.manualLookupIndex?.catalog!==catalog||this.manualLookupIndex?.brands!==brands){
      const names=new Map(brands.map(b=>[String(b.id),b.name]));
      const rows=catalog.filter(p=>p.barcodeStatus!=='Pending receiving').map(p=>({p,category:String(p.category||'').trim()||'Uncategorized',label:lookupLabel(p.name,names.get(String(p.brandId)),p.size,p.sizeUnit),search:[p.name,names.get(String(p.brandId)),p.size,p.sizeUnit,p.barcode,p.category].filter(Boolean).join(' ')}));
      this.manualLookupIndex={catalog,brands,rows,categories:[...new Set(rows.map(r=>r.category))].sort((a,b)=>a.localeCompare(b))};
    }
    const {rows,categories}=this.manualLookupIndex,categoryOf=p=>String(p.category||'').trim()||'Uncategorized';
    const results=rows.filter(r=>(!manualCategory||r.category===manualCategory)&&(!this.state.manualSubcategoryId||String(r.p.subcategoryId)===String(this.state.manualSubcategoryId))&&searchMatches(r.search,manualSearch.trim()));
    const pageSize=20,pages=Math.max(1,Math.ceil(results.length/pageSize)),page=Math.min(this.state.manualLookupPage||0,pages-1),visible=results.slice(page*pageSize,(page+1)*pageSize);
    return h("div",{key:"mlm",style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:16}},
      h("div",{className:"manual-lookup-dialog",role:"dialog","aria-modal":true,"aria-label":"Manual Product Lookup",onKeyDown:e=>{if(e.key==="Escape"){e.stopPropagation();this.closeManualLookup();}},style:{width:520,maxWidth:"100%",maxHeight:"80vh",background:"#fff",borderRadius:14,display:"flex",flexDirection:"column",overflow:"hidden"}},[
        h("div",{key:"header",className:"manual-lookup-header"},[
          h("h2",{style:{fontSize:18,margin:0}},"Manual Product Lookup")
        ]),
        h("div",{key:"body",className:"dialog-scroll manual-lookup-body",tabIndex:0,"aria-label":"Product lookup results and filters",style:{minHeight:0,overflowY:"auto",padding:20}},[
        h("div",{key:"filters",className:"manual-lookup-filters"},[
          h("label",{key:"category",className:"field-group",htmlFor:"manual-category"},["Category",
            h("select",{key:"select",id:"manual-category",value:manualCategory,onChange:e=>this.setState({manualCategory:e.target.value,manualSubcategoryId:"",manualLookupPage:0})},[
              h("option",{key:"all",value:""},"All categories"),
              ...categories.map(category=>h("option",{key:category,value:category},category)),
            ])]),
          this.buildSubcategorySelect(manualCategory,this.state.manualSubcategoryId,e=>this.setState({manualSubcategoryId:e.target.value,manualLookupPage:0})),
        ]),
        h("label",{key:"search-label",className:"manual-lookup-search-label",htmlFor:"manual-search"},"Search"),
        h("input",{key:"search",id:"manual-search",value:manualSearch,onChange:this.setManualSearch,"aria-label":"Search products",placeholder:"Search products...",style:{width:"100%",boxSizing:"border-box",padding:10,border:"1px solid "+COLORS.border,borderRadius:8,marginBottom:10}}),
        h("div",{key:"count",style:{fontSize:12,color:COLORS.textSoft,marginBottom:12}},results.length+" product(s) found"),
        ...categories.filter(category=>visible.some(r=>r.category===category)).map(category=>h("section",{key:category,style:{marginBottom:10}},[
          h("h3",{key:"heading",className:"manual-lookup-category"},category),
          ...visible.filter(r=>r.category===category).map(({p,label})=>{
            const available=p.status==="Active"&&this.sellableStock(p)>0;
            return h("button",{key:p.id,type:"button",disabled:!available||!!this.state.stockSelectionPending||!!this.state.checkoutStockChecking,onClick:this.addManualProduct(p),style:{width:"100%",background:"transparent",border:0,borderBottom:"1px solid #eef1f6",display:"flex",justifyContent:"space-between",gap:12,textAlign:"left",padding:"12px 8px",cursor:available?"pointer":"not-allowed",opacity:available?1:0.5}},[
              h("span",{key:"details"},[h("span",{key:"name",style:{display:"block",fontWeight:600,fontSize:13}},label),h("span",{key:"stock",style:{display:"block",fontSize:11,color:COLORS.textMuted}},p.status!=="Active"?p.status:this.sellableStock(p)>0?this.sellableStock(p)+" sellable":"Unavailable: "+((p.exclusionReasons||[]).join("; ")||"No eligible stock"))]),
              h("span",{key:"price",style:{fontWeight:700,whiteSpace:"nowrap"}},peso(p.price)),
            ]);
          }),
        ])),
        results.length>pageSize?h('div',{className:'manual-lookup-pagination'},[h('button',{type:'button',className:'kita-button',disabled:page===0,onClick:()=>this.setState({manualLookupPage:page-1})},'Previous'),h('span',{role:'status'},'Page '+(page+1)+' of '+pages),h('button',{type:'button',className:'kita-button',disabled:page>=pages-1,onClick:()=>this.setState({manualLookupPage:page+1})},'Next')]):null,
        !results.length?h("p",{key:"empty",style:{textAlign:"center",padding:16,color:COLORS.textSoft}},"No products match. Try another category or search."):null,
        ]),
        h("div",{key:"footer",className:"manual-lookup-footer",style:{flexShrink:0,padding:"12px 20px",background:"#fff",borderTop:"1px solid "+COLORS.border}},
          h("button",{key:"close",type:"button",onClick:this.closeManualLookup,style:{width:"100%",minHeight:44,padding:10,background:COLORS.red,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Close")),
      ]));
  }
  buildSeniorModal(){ const {seniorForm}=this.state; return React.createElement("div",{key:"sm",style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50}},
    React.createElement("div",{style:{width:360,maxWidth:'calc(100vw - 32px)',maxHeight:'calc(100dvh - 32px)',overflowY:'auto',background:"#fff",borderRadius:14,padding:20}},[
      React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},"Customer Discount (10%)"),React.createElement("label",null,["Discount Type",React.createElement("select",{value:seniorForm.type||"senior",onChange:this.setSeniorField("type"),"aria-label":"Customer discount type"},[React.createElement("option",{value:"senior"},"Senior (10%)"),React.createElement("option",{value:"pwd"},"PWD (10%)")])]),
      React.createElement("input",{key:"n","data-field":"seniorName",value:seniorForm.name,onChange:this.setSeniorField("name"),placeholder:"Full name *",style:{width:"100%",padding:"9px 10px",border:"1px solid "+COLORS.border,borderRadius:8,marginBottom:8}}),
      React.createElement("input",{key:"id","data-field":"seniorId",value:seniorForm.idNumber,onChange:this.setSeniorField("idNumber"),placeholder:"Senior/PWD ID number *",style:{width:"100%",padding:"9px 10px",border:"1px solid "+COLORS.border,borderRadius:8,marginBottom:12}}),
      React.createElement("div",{key:"a",style:{display:"flex",gap:8}},[React.createElement("button",{key:"c",onClick:this.closeSeniorPwd,style:{flex:1,padding:10,background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),React.createElement("button",{key:"a",onClick:this.applySeniorPwd,style:{flex:1,padding:10,background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Apply Discount")]),
    ])); }
  buildOverrideModal(){ const h=React.createElement,s=this.state,line=s.cart.find(l=>l.lineId===s.overrideLine);
    if(!line)return null;
    const regular=Number(line.originalPrice??line.unitPrice),unlocked=s.overrideStep==="price",managers=(s.data.USERS?.manager||[]).filter(m=>m.status==="Active");
    const field={width:"100%",boxSizing:"border-box",padding:"10px",border:"1px solid "+COLORS.border,borderRadius:8,marginBottom:12,font:"inherit"};
    return h("div",{key:"om",style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:16},onKeyDown:e=>{if(e.key==="Escape")this.closeOverride();}},
      h("form",{role:"dialog","aria-modal":true,"aria-labelledby":"override-title",noValidate:true,onSubmit:unlocked?this.confirmOverride:this.unlockOverride,style:{width:380,maxWidth:"100%",maxHeight:"calc(100dvh - 32px)",overflowY:"auto",background:"#fff",borderRadius:14,padding:20}},[
        h("div",{key:"t",id:"override-title",style:{fontWeight:800,fontSize:16}},unlocked?"Price Override":"Manager Approval"),
        h("p",{key:"p",style:{fontSize:12,color:COLORS.textSoft,margin:"4px 0 14px"}},(line.name||"Item")+". Regular price "+peso(regular)),
        ...(unlocked?[
          h("label",{key:"pl",htmlFor:"override-price",style:{fontSize:12,fontWeight:700}},"New price (₱)"),
          h("input",{key:"pi",id:"override-price",type:"number",step:"0.01",min:s.overrideMin,max:regular,autoFocus:true,value:s.overridePrice,onChange:this.setOverridePrice,style:field}),
          h("textarea",{key:"r","aria-label":"Reason for override",value:s.overrideReason,onChange:this.setOverrideReason,maxLength:500,placeholder:"Reason for override *",style:{...field,minHeight:60}}),
        ]:[
          h("select",{key:"m","aria-label":"Approving manager",value:s.overrideManagerId,onChange:this.setOverrideManager,style:field},[h("option",{key:"e",value:""},"Select approving manager"),...managers.map(m=>h("option",{key:m.id,value:m.id},m.name))]),
          h(PinInput,{key:"pin",inputMode:"numeric",maxLength:4,autoComplete:"off",autoFocus:true,"aria-label":"Manager PIN",placeholder:"Manager 4-digit PIN (typed by the manager)",value:s.overridePin,onChange:this.setOverridePin,style:field}),
        ]),
        s.overrideError?h("p",{key:"err",role:"alert",style:{color:COLORS.red,fontSize:12,margin:"0 0 12px"}},s.overrideError):null,
        h("div",{key:"a",style:{display:"flex",gap:8}},[
          h("button",{key:"c",type:"button",onClick:this.closeOverride,style:{flex:1,padding:10,background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),
          h("button",{key:"ok",type:"submit",disabled:!!s.overrideBusy,style:{flex:1,padding:10,background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},unlocked?"Apply New Price":s.overrideBusy?"Checking...":"Continue"),
        ]),
      ])); }
  buildTransactionView(t,exchange=false){
    const h=React.createElement;
    const amount=value=>Number(value||0).toLocaleString("en-PH",{minimumFractionDigits:2,maximumFractionDigits:2});
    const row=(label,value,extra="")=>h("div",{key:label,className:"receipt-row "+extra},[h("span",{key:"label"},label),h("span",{key:"value"},value)]);
    return h("div",{className:"receipt-wrap"},[
      h("article",{key:"paper",className:"grocery-receipt","aria-label":"Sales receipt"},[
        h("header",{key:"header",className:"receipt-header"},[
          h("h2",{key:"brand"},"KITA"),h("div",{key:"title"},"SALES RECEIPT"),
        ]),
        h("div",{key:"meta",className:"receipt-section"},[
          row("Transaction No.",transactionNo(t)),row("Date",t.date),row("Cashier",t.cashier),
        ]),
        h("div",{key:"items",className:"receipt-section"},[
          row("ITEM / QTY x PRICE","AMOUNT","receipt-column-head"),
          ...t.cart.map((line,i)=>h("div",{key:i,className:"receipt-item"},[
            h("div",{key:"name",className:"receipt-item-name"},line.name),
            row(line.qty+" x "+amount(line.unitPrice),amount(line.qty*line.unitPrice)),
          ])),
        ]),
        h("div",{key:"totals",className:"receipt-section"},[
          row("Subtotal",amount(t.totals.subtotal)),
          ...(t.totals.promotionDiscount==null?[row('Discount','-'+amount(t.totals.discount))]:[row('Promotion Discount','-'+amount(t.totals.promotionDiscount)),row(t.discountType==='pwd'?'PWD Discount':t.discountType==='employee'?'Employee Discount':t.discountType==='senior'?'Senior Discount':'Customer Discount','-'+amount(t.totals.customerDiscount)),...(Number(t.totals.overrideDiscount)>0?[row('Price Override Discount','-'+amount(t.totals.overrideDiscount))]:[])]),
          row("TOTAL (\u20B1)",amount(t.totals.grandTotal),"receipt-total"),
          row("Items purchased",String(t.cart.reduce((sum,line)=>sum+Number(line.qty),0))),
        ]),
        h("div",{key:"payment",className:"receipt-section"},[
          row("Payment method",t.paymentMode),
          t.exchangeOriginalUuid?row("Original purchase",t.exchangeOriginalUuid):null,
          t.exchangeOriginalUuid?row("Exchange credit",amount(t.exchangeCredit)):null,
          row(t.exchangeOriginalUuid?"Cash received":"Amount received",amount(Number(t.tendered)-Number(t.exchangeCredit||0))),
          row("Amount paid",amount(t.paid)),row("CHANGE (\u20B1)",amount(t.change),"receipt-emphasis"),
          t.referenceNo?row("Reference",t.referenceNo):null,
        ]),
        h("div",{key:"tax",className:"receipt-section receipt-tax"},[
          row("VAT-exempt sales",amount(t.totals.vatExempt)),
        ]),
        h("footer",{key:"footer",className:"receipt-footer"},[
          h("strong",{key:"thanks"},"THANK YOU FOR SHOPPING!"),
          h("div",{key:"keep"},"Please keep this receipt."),h("div",{key:"visit"},"We look forward to your next visit."),
        ]),
      ]),
      btn('Print Receipt',()=>window.print()),
      h("button",{key:"new",onClick:exchange?()=>this.setState({exchangeReceiptOpen:false}):this.newSale,className:"primary-button receipt-new-sale"},exchange?"Close Receipt":"Start New Sale"),
    ]);
  }

  buildRefunds(){
    const {data,refundTxn,refundLookup,refundError}=this.state;
    if(!data) return null;
    if(this.state.exchangeReceiptOpen&&this.state.exchangeTransaction){const t=this.state.exchangeTransaction;return this.buildTransactionView({...t,cart:t.lines,totals:{subtotal:t.subtotal,discount:t.discountAmount,promotionDiscount:t.promotionDiscount,customerDiscount:t.customerDiscount,overrideDiscount:t.overrideDiscount,grandTotal:t.total,vatExempt:t.total}},true);}
    const field=(key,label,type="text")=>React.createElement(type==="password"?PinInput:"input",{key,type,"data-field":key,placeholder:label,"aria-label":label,value:this.state[key]||"",onChange:e=>this.setState({[key]:e.target.value}),maxLength:type==="password"?4:255,...(type==="number"?{min:0,step:"0.01"}:{}),inputMode:type==="password"?"numeric":undefined,autoComplete:"off",style:{padding:10,marginBottom:10,width:"100%",boxSizing:"border-box"}});
    return React.createElement("div",null,[
      moduleTitle("Refunds, Exchanges & Voids"),
      card([field("refundLookup","Transaction Number"),btn("Find Transaction",this.doRefundLookup,"primary")],{marginBottom:16}),
      refundError&&!refundTxn?React.createElement("p",{key:"error",role:"alert",style:{color:COLORS.red}},refundError):null,
      refundTxn?React.createElement("dialog",{key:"refund-view",className:"purchase-details-dialog refund-dialog","aria-label":"Transaction details",ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();this.closeRefundView();}},[
        React.createElement("h3",{key:"transaction"},transactionNo(refundTxn)),
        React.createElement("dl",{key:"summary",className:"refund-summary"},[['Payment',refundTxn.paymentMode],['Status',badge(transactionStatus(refundTxn))],['Total Paid',peso(refundTxn.total)]].map(([label,value])=>React.createElement('div',{key:label},[React.createElement('dt',{key:'t'},label),React.createElement('dd',{key:'d'},value)]))),
        (refundTxn.lines||[]).length?React.createElement("div",{key:"items",className:"table-scroll"},table(["Product Name","Quantity","Line Total"],refundTxn.lines.map((line,i)=>tr([td(line.name),td(line.qty),td(peso(line.lineTotal))],i)))):null,
        refundTxn.promotionDiscount!=null?React.createElement('dl',{className:'transaction-discount-breakdown'},[['Promotion Discount',refundTxn.promotionDiscount],[refundTxn.discountType==='pwd'?'PWD Discount':refundTxn.discountType==='senior'?'Senior Discount':refundTxn.discountType==='employee'?'Employee Discount':'Customer Discount',refundTxn.customerDiscount],['Price Override Discount',refundTxn.overrideDiscount]].filter(([,value])=>Number(value)>0).map(([label,value])=>React.createElement('div',{key:label},[React.createElement('dt',null,label),React.createElement('dd',null,peso(value))]))):null,
        this.state.approvalResult?React.createElement("p",{key:"result"},this.state.approvalResult):null,
        this.state.exchangeTransaction?btn('View Replacement Receipt',()=>this.setState({exchangeReceiptOpen:true})):null,
        ["Unused","Paid","Partially Refunded"].includes(refundTxn.status)?React.createElement("div",{key:"actions"},[
          React.createElement("p",{key:"choose"},"Choose what you want to do with this transaction:"),
          React.createElement("div",{key:"choices",style:{display:"flex",gap:8,marginBottom:16}},
            (refundTxn.status==="Partially Refunded"||refundTxn.paymentMode!=="Cash"?["refund"]:["refund","exchange","void"]).map(action=>btn(action.charAt(0).toUpperCase()+action.slice(1),()=>this.chooseRefundAction(action),this.state.refundAction===action?"primary":undefined))),
          this.state.refundAction?React.createElement("div",{key:"selected-action"},[
          React.createElement("h4",{key:"action-title"},this.state.refundAction.charAt(0).toUpperCase()+this.state.refundAction.slice(1)+" details"),
          this.state.refundAction==="void"?React.createElement("p",{key:"void-note"},"Only same-day transactions can be voided."):null,
          this.state.refundAction==="refund"?React.createElement("label",{key:"refund-classification",style:{display:"block",marginBottom:12}},["Refund reason *",React.createElement("select",{"aria-label":"Refund reason","data-field":"refundClass",value:this.state.refundClass||"",onChange:e=>this.setState({refundClass:e.target.value,returnRequestKey:null}),style:{display:"block",padding:10,width:"100%"}},[React.createElement("option",{key:"blank",value:""},"Select reason"),...["Damaged","Expired","Incorrect Item","Cancellation","Returnable"].map(value=>React.createElement("option",{key:value,value},value))])]):field("refundClass","Reason for "+this.state.refundAction+" *"),
          this.state.refundAction==="refund"?React.createElement("div",{key:"return-lines"},[
            ...(refundTxn.lines||[]).map(line=>React.createElement("label",{key:line.productId,style:{display:"block",marginBottom:10}},[line.name+" - "+(line.qty-line.refundedQty)+" refundable",React.createElement("input",{type:"number",min:0,max:line.qty-line.refundedQty,step:1,"aria-label":"Refund quantity for "+line.name,"data-field":"refundQty-"+line.productId,value:this.state.refundQuantities?.[line.productId]||"",onChange:e=>{const v=e.target.value;this.setState(s=>({refundQuantities:{...s.refundQuantities,[line.productId]:v},returnRequestKey:null}));},style:{padding:8,marginLeft:10,width:80}})])),
            !(refundTxn.lines||[]).length?React.createElement("p",{key:"legacy"},"This legacy transaction has no saved item details. Manual reconciliation is required."):null,
            this.state.refundClass?React.createElement("p",{key:"disposition"},["Damaged","Expired"].includes(this.state.refundClass)?"Returned items will be written off and kept out of sellable stock.":"Returned items will be restored to their original inventory batch; expired or recalled batches remain blocked from sale."):null,
            refundTxn.paymentMode!=="Cash"?field("providerRefundId","Successful PayMongo Refund Reference"):null,
          ]):null,
          React.createElement("p",{key:"instructions"},"The manager on duty must select their name and personally enter their approval PIN at this counter."),
          React.createElement("select",{key:"manager","aria-label":"Approving manager","data-field":"approvalManagerId",value:this.state.approvalManagerId||"",onChange:e=>this.setState({approvalManagerId:e.target.value,approvalPin:""}),style:{padding:10,marginBottom:10,width:"100%"}},[
            React.createElement("option",{key:"empty",value:""},"Select approving manager"),
            ...(data.USERS?.manager||[]).filter(m=>m.status==="Active").map(manager=>React.createElement("option",{key:manager.id,value:manager.id},manager.name)),
          ]),
          field("approvalPin","Manager 4-digit PIN *","password"),
          this.state.refundAction==="exchange"?React.createElement("div",{key:"exchange-details"},[React.createElement("p",null,"Exchange the full cash purchase for one replacement of equal or higher value. Do not restock damaged goods. Expired or recalled goods remain blocked if physically returned."),React.createElement("label",null,[React.createElement("input",{type:"checkbox",checked:this.state.refundRestock!==false,onChange:e=>this.setState({refundRestock:e.target.checked})}),"Receive returned items into physical stock"]),React.createElement("select",{key:"replacement","aria-label":"Exchange replacement","data-field":"exchangeReplacement",value:this.state.exchangeReplacement||"",onChange:this.setExchangeReplacement,style:{padding:10,marginBottom:16,width:"100%"}},[
            React.createElement("option",{key:"empty",value:""},"Select exchange replacement"),
            ...data.PRODUCTS.filter(p=>p.status==="Active"&&!p.archivedAt&&this.sellableStock(p)>0&&Number(p.price)>=Number(refundTxn.total)).map(p=>React.createElement("option",{key:p.id,value:p.id},p.name+" - "+peso(p.price))),
          ]),React.createElement("p",null,"Purchase credit: "+peso(refundTxn.total)+" | Cash difference: "+peso(Math.max(0,Number(data.PRODUCTS.find(p=>String(p.id)===String(this.state.exchangeReplacement))?.price||0)-Number(refundTxn.total)))),field("exchangeTendered","Cash Received for Price Difference","number")]):null,
          btn("Approve "+this.state.refundAction.charAt(0).toUpperCase()+this.state.refundAction.slice(1),()=>this.submitManagerAction(this.state.refundAction),this.state.refundAction==="void"?"danger":"primary"),
          ]):null,
        ]):null,
        refundError?React.createElement("p",{key:"error",role:"alert",style:{color:COLORS.red}},refundError):null,
        btn("Close",this.closeRefundView),
      ]):null,
      this.recentRefundable(),
    ]);
  }
  loadCashShift=async()=>{
    try{const r=await this.sessionFetch('/api/cashier-shifts/current',{headers:{Accept:'application/json'},credentials:'same-origin'});const d=await r.json();if(!r.ok)throw new Error(d.message||'Could not load cash shift.');this.setState({cashShift:d.shift,cashShiftEntries:d.entries||[],cashShiftExpected:d.expectedCash,cashShiftLoaded:true,cashShiftError:''});}
    catch(e){this.setState({cashShiftLoaded:true,cashShiftError:e.message});}
  };
  loadCashShiftHistory=async()=>{try{const r=await this.sessionFetch('/api/cashier-shifts/history',{headers:{Accept:'application/json'},credentials:'same-origin'});const d=await r.json();if(!r.ok)throw new Error(d.message);this.setState({cashShiftHistory:d.shifts||[]});}catch(e){this.toast(e.message,'error');}};
  amountError=(value,label,zeroAllowed=true)=>String(value??'').trim()===''?label+' is required.':!this.validAmount(String(value).trim())||(!zeroAllowed&&Number(value)<=0)?'Enter a valid amount'+(zeroAllowed?'.':' above zero.'):'';
  checkFields=checks=>{markFields(checks);return !checks.some(c=>c[1]);};
  openCashShift=async()=>{const approve=this.state.role==='cashier';if(!this.checkFields([['openingCash',this.amountError(this.state.openingCash,'Starting cash')],...(approve?[['openManager',this.state.cashOpenManagerId?'':'Select the approving manager.'],['openPin',/^\d{4}$/.test(this.state.cashOpenPin||'')?'':'Enter the 4-digit PIN.']]:[])]))return;if(!await this.requestConfirmation('Open the cash drawer shift with starting cash of '+peso(this.state.openingCash)+'?',{title:'Open Shift',confirmLabel:'Open Shift'}))return;try{await this.authPost('/api/cashier-shifts',{openingCash:this.state.openingCash,...(approve?{manager_id:Number(this.state.cashOpenManagerId),manager_pin:this.state.cashOpenPin}:{})});this.setState({openingCash:'',cashOpenManagerId:'',cashOpenPin:''});await this.loadCashShift();this.toast('Cash drawer shift opened.');}catch(e){this.toast(e.message,'error');}};
  moveCashShift=async()=>{const m=this.state;if(!this.checkFields([['moveAmount',this.amountError(m.cashMoveAmount,'Amount',false)],['moveReason',String(m.cashMoveReason||'').trim()?'':'Reason is required.'],['moveManager',m.cashMoveManagerId?'':'Select the approving manager.'],['movePin',/^\d{4}$/.test(m.cashMovePin||'')?'':'Enter the 4-digit PIN.']]))return;if(!await this.requestConfirmation('Record cash '+String(m.cashMoveType||'movement').toLowerCase()+' of '+peso(m.cashMoveAmount)+'? Reason: '+String(m.cashMoveReason||'').trim()+'.',{title:'Record Cash Movement',confirmLabel:'Record'}))return;try{await this.authPost('/api/cashier-shifts/movement',{type:this.state.cashMoveType,amount:this.state.cashMoveAmount,reason:this.state.cashMoveReason,manager_id:this.state.cashMoveManagerId,manager_pin:this.state.cashMovePin});this.setState({cashMoveAmount:'',cashMoveReason:'',cashMovePin:'',cashDialog:null});await this.loadCashShift();this.toast('Cash movement recorded.');}catch(e){this.setState({cashMovePin:''});this.toast(e.message,'error');}};
  closeCashShift=async()=>{const m=this.state,over=String(m.countedCash??'').trim()!==''&&Math.round((Number(m.countedCash)-Number(m.cashShiftExpected||0))*100)!==0;if(!this.checkFields([['countedCash',this.amountError(m.countedCash,'Cash counted')],['differenceReason',over&&!String(m.differenceReason||'').trim()?'Explain the shortage or excess.':''],['closeManager',m.cashCloseManagerId?'':'Select the approving manager.'],['closePin',/^\d{4}$/.test(m.cashClosePin||'')?'':'Enter the 4-digit PIN.']]))return;if(!await this.requestConfirmation('Close this cash drawer shift? Expected '+peso(m.cashShiftExpected)+', counted '+peso(m.countedCash)+'. A closed shift cannot be reopened.',{title:'Close Shift'}))return;try{const r=await this.authPost('/api/cashier-shifts/close',{countedCash:this.state.countedCash,differenceReason:this.state.differenceReason,manager_id:Number(this.state.cashCloseManagerId),manager_pin:this.state.cashClosePin});this.setState({countedCash:'',differenceReason:'',cashCloseManagerId:'',cashClosePin:'',cashDialog:null,cashShift:r.shift,cashShiftExpected:r.shift.expected_cash});await this.loadCashShift();await this.loadCashShiftHistory();this.setState({closedShift:r.shift});}catch(e){this.toast(e.message,'error');}};
  buildCashShift=(asPrompt=false)=>{
    const h=React.createElement,s=this.state,shift=s.cashShift,field=(label,value,onChange,extra={})=>h('label',{className:'field-group'},[label,h('input',{type:'number',min:0,step:'0.01',value,onChange,...extra})]);
    if(!s.cashShiftLoaded)return card(loadingStatus('Loading cash drawer shift...'));
    if(s.cashShiftError)return card([h('p',{role:'alert'},s.cashShiftError),btn('Retry',this.loadCashShift)]);
    if(!shift){
      if(asPrompt&&s.cashShiftPromptDismissed)return card([h('p',null,'Open a cash drawer shift before checkout.'),btn('Open Cash Drawer Shift',()=>this.setState({cashShiftPromptDismissed:false}),'primary')]);
      const closePrompt=()=>this.setState({cashShiftPromptDismissed:true});
      const form=card([h('h2',null,'Open Cash Drawer Shift'),field('Starting Cash (₱) *',s.openingCash,e=>this.setState({openingCash:e.target.value}),{required:true,'data-field':'openingCash'}),
        ...(s.role==='cashier'?[
          h('label',{key:'om',className:'field-group'},['Approving manager *',h('select',{'data-field':'openManager',value:s.cashOpenManagerId,onChange:e=>this.setState({cashOpenManagerId:e.target.value})},[h('option',{value:''},'Select approving manager'),...(s.data?.USERS?.manager||[]).filter(m=>m.status==='Active').map(m=>h('option',{key:m.id,value:m.id},m.name))])]),
          h('label',{key:'op',className:'field-group'},['Manager 4-digit PIN *',h(PinInput,{'data-field':'openPin',inputMode:'numeric',maxLength:4,autoComplete:'off',value:s.cashOpenPin,onChange:e=>this.setState({cashOpenPin:e.target.value})})]),
        ]:[]),
        btn('Open Shift',this.openCashShift,'primary')]);
      return asPrompt?h('div',{style:{position:'fixed',inset:0,background:'rgba(15,31,74,0.38)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50,padding:16}},h('div',{role:'dialog','aria-modal':true,'aria-label':'Open Cash Drawer Shift',className:'shift-prompt',onKeyDown:e=>{if(e.key==='Escape'){e.preventDefault();closePrompt();}},style:{position:'relative',width:460,maxWidth:'100%',background:'#fff',padding:20}},[
        h('button',{type:'button','aria-label':'Close starting cash popup',title:'Close',autoFocus:true,onClick:closePrompt,style:{position:'absolute',top:8,right:8,width:36,height:36,display:'flex',alignItems:'center',justifyContent:'center',border:0,borderRadius:8,background:'#fff',color:COLORS.text,fontSize:26,cursor:'pointer'}},'\u00d7'),form
      ])):h('div',{className:'open-shift-form'},form);
    }
    const expected=Number(s.cashShiftExpected||0),difference=Number(s.countedCash||0)-expected;
    const modal=(title,key,body,actions)=>h('div',{key,className:'cash-modal-backdrop',onKeyDown:e=>{if(e.key==='Escape')this.setState({cashDialog:null});}},h('div',{role:'dialog','aria-modal':true,'aria-label':title,className:'cash-modal'},[h('h3',{key:'t'},title),h('div',{key:'b',className:'cash-modal-body'},body),h('div',{key:'a',className:'cash-modal-actions'},actions)]));
    const cancel=h('button',{key:'c',type:'button',className:'kita-button',onClick:()=>this.setState({cashDialog:null})},'Cancel');
    const counted=String(s.countedCash??'').trim()!=='',hasDiff=counted&&Math.round(difference*100)!==0;
    return h('div',null,[
      h('div',{key:'drawer',className:'drawer-bar'},[
        h('dl',{key:'facts'},[['Opened',String(shift.opened_at||'').slice(0,16)],['Cashier',shift.cashier_name],['Starting Cash',peso(shift.opening_cash)],['Expected Cash',peso(expected)]].map(([label,value])=>h('div',{key:label},[h('dt',{key:'t'},label),h('dd',{key:'d'},value)]))),
        h('div',{key:'acts',className:'drawer-bar-actions'},[btn('Add or Remove Cash',()=>this.setState({cashDialog:'move'}),'primary'),
          h('button',{key:'close',type:'button',className:'kita-button','data-action-tone':'outline',onClick:()=>this.setState({cashDialog:'close'})},'Close Shift')]),
      ]),
      s.cashDialog==='move'?modal('Add or remove cash','move',[
        h('label',{key:'ty',className:'field-group'},['Type *',h('select',{'aria-label':'Cash movement type',value:s.cashMoveType,onChange:e=>this.setState({cashMoveType:e.target.value})},[h('option',{value:'added'},'Add cash'),h('option',{value:'removed'},'Remove cash')])]),
        field('Amount (₱) *',s.cashMoveAmount,e=>this.setState({cashMoveAmount:e.target.value}),{'data-field':'moveAmount',placeholder:'0.00'}),
        h('label',{key:'re',className:'field-group'},['Reason *',h('input',{'data-field':'moveReason',value:s.cashMoveReason,placeholder:'e.g. Change fund top-up',onChange:e=>this.setState({cashMoveReason:e.target.value})})]),
        h('label',{key:'ma',className:'field-group'},['Approving manager *',h('select',{'data-field':'moveManager',value:s.cashMoveManagerId,onChange:e=>this.setState({cashMoveManagerId:e.target.value})},[h('option',{value:''},'Select approving manager'),...(s.data?.USERS?.manager||[]).filter(m=>m.status==='Active').map(m=>h('option',{key:m.id,value:m.id},m.name))])]),
        h('label',{key:'pi',className:'field-group'},['Manager 4-digit PIN *',h(PinInput,{'data-field':'movePin',inputMode:'numeric',maxLength:4,autoComplete:'off',value:s.cashMovePin,onChange:e=>this.setState({cashMovePin:e.target.value})})]),
      ],[cancel,h('button',{key:'s',type:'button',className:'primary-button',onClick:this.moveCashShift},'Save')]):null,
      s.cashDialog==='close'?modal('Close shift','close',[
        h('p',{key:'ex',className:'cash-modal-note'},'Expected cash: '+peso(expected)),
        field('Cash counted (₱) *',s.countedCash,e=>this.setState({countedCash:e.target.value}),{'data-field':'countedCash',placeholder:'0.00'}),
        counted?h('p',{key:'df',className:'cash-difference'+(hasDiff?' is-off':'')},'Difference: '+peso(difference)+(hasDiff?(difference>0?' (excess)':' (shortage)'):'')):null,
        hasDiff?h('label',{key:'dr',className:'field-group'},['Explain shortage or excess *',h('input',{'data-field':'differenceReason',value:s.differenceReason,onChange:e=>this.setState({differenceReason:e.target.value})})]):null,
        h('label',{key:'cm',className:'field-group'},['Approving manager *',h('select',{'data-field':'closeManager',value:s.cashCloseManagerId,onChange:e=>this.setState({cashCloseManagerId:e.target.value})},[h('option',{value:''},'Select approving manager'),...(s.data?.USERS?.manager||[]).filter(m=>m.status==='Active').map(m=>h('option',{key:m.id,value:m.id},m.name))])]),
        h('label',{key:'cp',className:'field-group'},['Manager 4-digit PIN *',h(PinInput,{'data-field':'closePin',inputMode:'numeric',maxLength:4,autoComplete:'off',value:s.cashClosePin,onChange:e=>this.setState({cashClosePin:e.target.value})})]),
      ],[cancel,h('button',{key:'s',type:'button',className:'primary-button',onClick:this.closeCashShift},'Close shift')]):null,
      (s.cashShiftEntries||[]).length?this.recordTable('cash-shift-entries',['Time','Type','Amount','Reference','Reason'],s.cashShiftEntries.map(e=>tr([td(e.created_at),td(String(e.type||'').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase())),td(peso(e.amount)),td(['added','removed'].includes(e.type)?'':e.transactionNumber||String(e.reference||'').replace(/^return-(\d+)$/,'Return #$1')),td(e.reason||'')],e.id))):null]);
  };
  cashShiftTable(key,shifts){
    return this.recordTable(key,['Shift','Cashier','Opened','Closed','Expected Cash','Counted Cash','Difference','Actions'],shifts.map(x=>{
      const closed=x.closed_at||'Open',expected=x.expected_cash===null?'Open':peso(x.expected_cash),counted=x.counted_cash===null?'Pending':peso(x.counted_cash),difference=x.counted_cash===null?'':peso(Number(x.counted_cash)-Number(x.expected_cash));
      return tr([td(x.id),td(x.cashier_name),td(x.opened_at),td(closed),td(expected),td(counted),td(difference),td(this.viewButton(key+'-'+x.id,'Cash Drawer Shift '+x.id,
        [['Cashier',x.cashier_name],['Opened',x.opened_at],['Closed',closed],['Starting Cash',peso(x.opening_cash)],['Expected Cash',expected],['Counted Cash',counted],['Difference',difference||'Pending'],['Difference Reason',x.difference_reason||'None']],
        [['Print Shift Summary',()=>window.open('/api/cashier-shifts/'+x.id+'/report','_blank','noopener'),'primary']]))],x.id);
    }));
  }
  buildCashDrawerHistory(){
    const h=React.createElement,s=this.state,rows=s.cashShiftHistory||[],tab=s.cashTab||'drawer';
    const tabBtn=(k,l)=>h('button',{key:k,type:'button','aria-pressed':tab===k,className:'cash-tab'+(tab===k?' is-active':''),onClick:()=>{this.setState({cashTab:k});if(k==='history')this.loadCashShiftHistory();}},l);
    return h('div',null,[
      h('div',{key:'tabs',className:'cash-tabs'},[tabBtn('drawer','Cash drawer'),tabBtn('history','History'),btn(tab==='history'?'Refresh Shifts':'Refresh Balance',tab==='history'?this.loadCashShiftHistory:this.loadCashShift)]),
      tab==='history'?(rows.length?this.cashShiftTable('drawer-history',rows):h('p',null,'No cash drawer shifts yet.')):(s.cashShift?this.buildCashShift():h('p',null,'You have no open cash drawer shift. Open one from Checkout.')),
    ]);
  }
  buildShift(){
    const {data}=this.state;
    if(!data) return card(loadingStatus("Loading shift transactions..."));
    const me=this.currentUser();
    const today=data.BUSINESS_DATE;
    const mine=(data.TRANSACTIONS||[]).filter(t=>t.cashierId!=null?String(t.cashierId)===String(this.state.authenticatedUser?.id)&&String(t.cashierRole).toLowerCase().replace(/[ _-]/g,"")===this.state.role:t.cashierEmail?t.cashierEmail===me.email:t.cashier===me.name);
    const transactions=mine.filter(t=>t.date===today);
    const sales=transactions.filter(t=>["Unused","Paid"].includes(t.status));
    const total=sales.reduce((sum,t)=>sum+Number(t.total),0);
    const h=React.createElement,statusKey=this.state.shiftStatusFilter||'all';
    const statusChips=[['all','All'],['Completed','Completed'],['Refunded','Refunded'],['Voided','Voided'],['Written off','Written off'],['Expired','Expired']];
    const refresh=h("button",{key:"refresh",type:"button",className:"kita-button","data-action-tone":"outline",onClick:()=>this.reloadCatalog().catch(()=>this.toast("Could not refresh shift transactions.","error"))},"\u27f3 Refresh");
    // One list for both tabs: Current Shift shows today; Past Shifts adds From/To to search earlier days.
    const txPanel=(withDates)=>{
      const from=withDates?this.state.shiftFrom||'':'',to=withDates?this.state.shiftTo||'':'';
      const inRange=mine.filter(t=>from||to?(!from||t.date>=from)&&(!to||t.date<=to):t.date===today);
      const countOf=k=>k==='all'?inRange.length:inRange.filter(t=>shiftStatusGroup(t)===k).length;
      const listed=inRange.filter(t=>statusKey==='all'||shiftStatusGroup(t)===statusKey);
      const rows=listed.map(t=>tr([td(transactionNo(t)),td(t.date),td(t.paymentMode),td(badge(shiftStatus(t))),td(peso(t.total)),td(t.status==="Pending Payment"?h("a",{href:"/payment/cancelled?uuid="+encodeURIComponent(t.uuid),style:{color:COLORS.brand,fontWeight:700}},"Review payment"):null)],t.uuid));
      return h("div",{key:"txpanel"},[
        withDates?h("div",{key:"datefilter",style:{display:"flex",flexWrap:"wrap",alignItems:"flex-end",gap:12,margin:"4px 0 12px"}},[["shiftFrom","From",from],["shiftTo","To",to]].map(([key,label,value])=>h("label",{key,style:{display:"flex",flexDirection:"column",gap:4,fontSize:12,fontWeight:700,color:COLORS.textSoft}},[label,h("input",{type:"date",value,max:key==="shiftFrom"?to||today:today,min:key==="shiftTo"?from||undefined:undefined,onChange:e=>this.setState({[key]:e.target.value})})])).concat([from||to?h("button",{key:"clear",type:"button",className:"kita-button kita-button--ghost",style:{height:38},onClick:()=>this.setState({shiftFrom:"",shiftTo:""})},"Clear"):null])):null,
        h("div",{key:"statuses",style:{display:"flex",flexWrap:"wrap",gap:8,margin:"0 0 12px"}},statusChips.map(([k,label])=>h("button",{key:k,type:"button",className:"kita-button kita-button--"+(statusKey===k?"primary":"ghost"),"data-action-tone":statusKey===k?"blue":"outline","aria-pressed":statusKey===k,onClick:()=>this.setState({shiftStatusFilter:k})},label+" ("+countOf(k)+")"))),
        listed.length?this.recordTable(withDates?"shift-history":"shift",["Transaction No.","Date","Payment","Status","Amount","Actions"],rows,{toolbarActions:refresh}):card([h("p",{key:"none"},inRange.length?"No transactions match this status.":from||to?"No transactions found for these dates.":"No transactions recorded for you today."),refresh]),
      ]);
    };
    const tab=this.state.shiftTab==="shifts"?"shifts":"transactions",view=this.state.shiftView==="past"?"past":"current";
    const tabButton=(group,label,items,active,onPick)=>h("div",{key:group,className:"cash-tabs",role:"group","aria-label":label},items.map(([key,text])=>h("button",{key,type:"button","aria-pressed":active===key,className:"cash-tab"+(active===key?" is-active":""),onClick:()=>onPick(key)},text)));
    return h("div",null,[
      moduleTitle("Shift",`${me.name} · Today, ${today||""}`),
      tabButton("tabs","Shift views",[["transactions","Transactions"],["shifts","Shifts"]],tab,key=>{this.setState({shiftTab:key});if(key==="shifts"&&view==="past")this.loadCashShiftHistory();}),
      tab==="transactions"
        ?h("div",{key:"transactions"},[
            h("p",{key:"totals",className:"shift-totals"},[
              h("span",{key:"n"},countLabel(transactions.length,"transaction")+" today"),
              h("span",{key:"c"},countLabel(sales.length,"completed sale")),
              h("span",{key:"t"},["Total ",h("strong",{key:"v"},peso(total))]),
            ]),
            txPanel(true),
          ])
        :h("div",{key:"shifts"},[
            h("div",{key:"views",role:"group","aria-label":"Shift list",style:{display:"flex",flexWrap:"wrap",gap:8,margin:"0 0 12px"}},[["current","Current Shift"],["past","Past Shifts"]].map(([key,text])=>h("button",{key,type:"button",className:"kita-button kita-button--"+(view===key?"primary":"ghost"),"data-action-tone":view===key?"blue":"outline","aria-pressed":view===key,onClick:()=>{this.setState({shiftView:key});if(key==="past")this.loadCashShiftHistory();}},text))),
            view==="past"
              ?((this.state.cashShiftHistory||[]).length?this.cashShiftTable('cash-shift-history',this.state.cashShiftHistory):card("No past shifts yet."))
              :h("div",{key:"drawer"},this.buildCashShift()),
          ]),
    ]);
  }

  // ---- Manager screens ----
  isLowStock=p=>p.needsReorder??(p.status==='Active'&&!p.archivedAt&&this.sellableStock(p)<=Number(p.minStock||0));
  managerLowStock=()=> (this.state.data?.PRODUCTS||[]).filter(p=>this.isLowStock(p))
    .sort((a,b)=>this.sellableStock(a)-this.sellableStock(b)||a.name.localeCompare(b.name));
  purchaseLowStock=productId=>()=>{
    const product=this.managerLowStock().find(p=>String(p.id)===String(productId));
    if(!product){this.toast('This product is no longer available in the low-stock list.','warn');return;}
    const supplier=(this.state.data.SUPPLIERS||[]).find(s=>String(s.id)===String(product.supplierId)&&s.status==='Active'&&!s.archivedAt);
    const cart=this.state.newReqCart||[];
    const selected=this.state.newReqSupplier||cart[0]?.supplierId||'';
    if(cart.length&&supplier&&selected&&String(selected)!==String(supplier.id)){
      this.toast('Your draft contains items for another supplier. Submit or clear that request first.','warn');
      this.goScreen('mgrRequest')();return;
    }
    const supplierId=cart.length?selected:(supplier?.id||'');
    const exists=cart.some(line=>String(line.productId)===String(product.id));
    const qty=Math.min(1000000,Math.max(1,Math.ceil(Number(product.minStock)-Number(product.stock)+1)));
    this.setState({newReqSupplier:String(supplierId),newReqCart:exists?cart:[...cart,{
      productId:product.id,name:product.name,category:product.category,unit:product.stockUnit||product.unit,qty,supplierId
    }],purchaseProductOpen:false,itemPickerOpen:false});
    this.goScreen('mgrRequest')();
    this.toast(exists?'This product is already in your purchase request.':supplierId?'Product added. Review the quantity before submitting.':'Product added. Select a supplier before submitting.');
  };
  buildDashboardSalesFilter(sales,keys){
    const pk=keys?.period||'dashboardPeriod',dk=keys?.date||'dashboardDate',after=keys?.after,set=patch=>this.setState(patch,after);
    const h=React.createElement;
    return h("div",{className:"dashboard-sales-filter"},[
      h("div",{key:"buttons",className:"dashboard-period-tabs",role:"group","aria-label":"Sales Period"},["daily","weekly","monthly","yearly"].map(value=>h("button",{key:value,type:"button","aria-pressed":this.state[pk]===value,onClick:()=>set({[pk]:value})},value[0].toUpperCase()+value.slice(1)))),
      h("label",{key:"period",className:"dashboard-period-select"},["Sales Period ",h("select",{value:this.state[pk],onChange:e=>set({[pk]:e.target.value})},
        ["daily","weekly","monthly","yearly"].map(value=>h("option",{key:value,value},value[0].toUpperCase()+value.slice(1))))]),
      h("label",{key:"date"},["Date in Period ",h("input",{type:"date",value:this.state[dk]||this.state.data.BUSINESS_DATE||"",onChange:e=>set({[dk]:e.target.value})})]),
      h("span",{key:"range",role:"status"},dashboardRangeLabel(sales.range)+(this.state[pk]==="weekly"?" (Monday–Sunday)":"")),
    ]);
  }
  buildProductComparison(sales){
    const h=React.createElement, quantities=new Map();
    sales.rows.forEach(row=>quantities.set(String(row.productId),(quantities.get(String(row.productId))||0)+Number(row.qty)));
    const ranked=[...quantities].map(([id,qty])=>({id,qty,name:this.state.data.PRODUCTS.find(p=>String(p.id)===id)?.name||'Product #'+id})).filter(p=>p.qty>0).sort((a,b)=>b.qty-a.qty||a.name.localeCompare(b.name));
    const top=ranked.slice(0,Math.min(3,Math.ceil(ranked.length/2))),topIds=new Set(top.map(p=>p.id));
    const least=ranked.filter(p=>!topIds.has(p.id)).sort((a,b)=>a.qty-b.qty||a.name.localeCompare(b.name)).slice(0,3);
    return card([
      h('div',{className:'dashboard-panel-heading'},[h('div',null,[h('h2',{className:'panel-title'},'Product Comparison'),null]),h('div',{className:'comparison-legend'},[h('span',{className:'comparison-top'},'Top selling'),h('span',{className:'comparison-least'},'Least selling')])]),
      top.length?h('figure',{className:'product-comparison-chart','aria-label':'Top and least selling products by units sold'},[
        h('div',{className:'comparison-axis-title'},'Units sold'),
        h('div',{className:'comparison-chart-scroll'},h('div',{className:'comparison-chart-body'},[
          h('div',{className:'comparison-y-axis'},[4,3,2,1,0].map(i=>h('span',{key:i},String(i*Math.max(1,Math.ceil(top[0].qty/4)))))),
          h('div',{className:'comparison-plot'},top.map((a,i)=>h('div',{key:a.id,className:'comparison-group'},
            [a,least[i]].map((product,j)=>h('div',{key:j,className:'comparison-column'},[
              h('div',{className:'comparison-bar-space'},product?h('div',{className:'comparison-vertical-bar '+(j?'is-least':'is-top'),style:{height:(product.qty/(Math.max(1,Math.ceil(top[0].qty/4))*4)*100)+'%'},title:product.name+': '+countLabel(product.qty,'unit')},h('span',null,String(product.qty))):null),
              h('div',{className:'comparison-product-name'},product?product.name:'No comparison product')
            ])))))
        ])),
        h('figcaption',null,'Least selling includes only products with recorded sales.')
      ]):h('p',{className:'record-empty'},'No sales recorded for this period.'),
      h('div',{className:'comparison-footer'},[h('span',null,'Units sold in selected period'),h('span',null,countLabel(least.length,'pair')+' compared')])
    ]);
  }
  loadCashierDashboard=async()=>{
    this.setState(s=>({cashierDash:{...(s.cashierDash||{}),loading:true,error:''}}));
    try{const q=new URLSearchParams({period:this.state.cashierPeriod||'daily'});if(this.state.cashierDate)q.set('date',this.state.cashierDate);const r=await this.sessionFetch('/api/cashier-dashboard?'+q,{headers:{Accept:'application/json'},cache:'no-store'});const body=await r.json();if(!r.ok)throw Error(body.message||'Unable to load your dashboard.');this.setState({cashierDash:{data:body,loading:false,error:''}});}
    catch(e){this.setState(s=>({cashierDash:{...(s.cashierDash||{}),loading:false,error:e.message}}));}
  };
  buildCashierDashboard(){
    const h=React.createElement,{data,cashierDash}=this.state;if(!data)return null;
    const d=cashierDash?.data,products=(data.PRODUCTS||[]).filter(p=>p.status==='Active'&&!p.archivedAt);
    const outOfStock=products.filter(p=>this.sellableStock(p)<=0).sort((a,b)=>a.name.localeCompare(b.name));
    const lowStock=this.managerLowStock().filter(p=>this.sellableStock(p)>0);
    const heading=(title,extra)=>h('div',{className:'dashboard-panel-heading'},[h('div',null,[h('h2',{className:'panel-title'},title),null]),extra]);
    const stockRow=(p,alertText)=>h('div',{key:p.id,className:'dashboard-record'},[h('div',{className:'dashboard-record-main'},[h('strong',null,this.productLabel(p)),h('p',null,['Available: ',h('b',{className:'dashboard-stock-alert'},String(this.sellableStock(p))),' / Minimum: '+(p.minStock||0)+' '+(p.stockUnit||p.unit||'')])]),badge(alertText)]);
    const today=data.BUSINESS_DATE,productName=id=>data.PRODUCTS.find(p=>String(p.id)===String(id))?.name||'Product #'+id;
    const promos=(data.PROMOTIONS||[]).filter(x=>!x.endedAt&&x.startDate<=today&&x.endDate>=today).sort((a,b)=>String(a.endDate).localeCompare(String(b.endDate))||String(a.name).localeCompare(String(b.name)));
    const promoScope=x=>{const ids=x.productIds||[];return x.type==='Category-Wide'&&x.category?'All '+x.category+' products':ids.length?ids.slice(0,3).map(productName).join(', ')+(ids.length>3?' +'+(ids.length-3)+' more':''):x.type;};
    const promoRow=x=>h('div',{key:x.id,className:'dashboard-record'},[h('div',{className:'dashboard-record-main'},[h('strong',null,x.name),h('p',null,promoScope(x)),h('small',null,x.type+' / Ends '+dashboardRangeLabel(x.endDate))]),h('span',{className:'status-badge',style:{background:COLORS.blueBg,color:'#1d4ed8',fontSize:11,fontWeight:700,padding:'3px 10px',borderRadius:20,display:'inline-block',whiteSpace:'nowrap'}},Number(x.discountPct)+'% off')]);
    const sales=d?{series:d.sales.series.map((p,i)=>({key:String(i),label:p.label,value:p.value})),total:d.sales.revenue,units:d.sales.units,rows:d.sales.count?[{}]:[],range:d.range}:null;
    const period=d?.period||this.state.cashierPeriod||'daily',names={daily:'Daily',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'},keys={period:'cashierPeriod',date:'cashierDate',after:()=>this.loadCashierDashboard()};
    return h('div',{className:'operations-dashboard'},[
      h('header',{key:'header',className:'dashboard-header'},[moduleTitle('Dashboard'),this.buildDashboardSalesFilter(sales||{range:this.state.cashierDate||this.state.data.BUSINESS_DATE||''},keys),
        h('button',{type:'button',className:'kita-button refresh-action',disabled:!!cashierDash?.loading,onClick:()=>{this.loadCashierDashboard();this.reloadCatalog().catch(e=>this.toast(e.message,'error'));}},'Refresh')]),
      cashierDash?.error?h('p',{key:'err',role:'alert'},cashierDash.error):null,
      !d&&!cashierDash?.error?h('p',{key:'load',role:'status'},'Loading your dashboard...'):null,
      d?h('div',{key:'metrics',className:'dashboard-metrics cashier-dashboard-metrics'},[
        kpi(names[period]+' Sales',d.sales.count,Number(d.sales.units).toLocaleString('en-PH')+' units sold',COLORS.brand),
        kpi(period==='daily'?"Today's Revenue":'Revenue',peso(d.sales.revenue),'Net of refunds',COLORS.brand),
        kpi('Remaining Cash Balance',d.cash.open?peso(d.cash.remaining):'No open shift',d.cash.open?'In your cash drawer':'Open a cash drawer shift in Checkout',d.cash.open?COLORS.green:COLORS.red),
        kpi('Void Transactions',d.voids.count,peso(d.voids.amount)+' voided',d.voids.count?COLORS.red:undefined),
      ]):null,
      d?h('div',{key:'charts',className:'dashboard-chart-grid'},[
        salesHistoryChart(sales,period,data.BUSINESS_DATE),
        card([heading('Active Promotions',h('span',{className:'status-badge',style:{background:COLORS.blueBg,color:'#1d4ed8',fontSize:11,fontWeight:700,padding:'3px 10px',borderRadius:20,display:'inline-block',whiteSpace:'nowrap'}},promos.length+(promos.length===1?' promo':' promos'))),h('div',{className:'dashboard-records',tabIndex:0,'aria-label':'Active promotions'},promos.length?promos.map(promoRow):h('p',{role:'status',className:'record-empty'},'No active promotions today.'))]),
      ]):null,
      h('div',{key:'promos',className:'dashboard-operations-grid cashier-promos'},[
        d?card([heading('Recent Voids',badge(d.voids.count+(d.voids.count===1?' void':' voids'))),
          h('div',{className:'dashboard-records',tabIndex:0,'aria-label':'Recent voided transactions'},d.voids.recent.length?d.voids.recent.map((v,i)=>h('div',{key:i,className:'dashboard-record'},[h('div',{className:'dashboard-record-main'},[h('strong',null,v.transactionNumber),h('p',null,v.time+' / '+peso(v.total)),h('small',null,v.reason)]),badge('Voided')])):h('p',{role:'status',className:'record-empty'},'No voids in this period.'))]):null,
      ]),
      h('div',{key:'operations',className:'dashboard-operations-grid'},[
        card([heading('Low Stock Products',badge(lowStock.length+' items')),h('div',{className:'dashboard-records',tabIndex:0,'aria-label':'Low stock products'},lowStock.length?lowStock.map(p=>stockRow(p,'Low stock')):h('p',{role:'status',className:'record-empty'},'No low-stock products.'))]),
        card([heading('Out of Stock Products',badge(outOfStock.length+' items')),h('div',{className:'dashboard-records',tabIndex:0,'aria-label':'Out of stock products'},outOfStock.length?outOfStock.map(p=>stockRow(p,'Out of stock')):h('p',{role:'status',className:'record-empty'},'No out-of-stock products.'))]),
      ]),
    ]);
  }
  buildMgrDashboard(){ return this.buildOperationsDashboard(true); }
  buildOperationsDashboard(manager){
    const {data}=this.state; if(!data)return null;
    const h=React.createElement;
    const sales=dashboardSales(data,this.state.dashboardPeriod,this.state.dashboardDate);
    const lowStock=this.managerLowStock();
    const heading=(title,description,extra)=>h('div',{className:'dashboard-panel-heading'},[h('div',null,[h('h2',{className:'panel-title'},title),null]),extra]);
    return h('div',{className:'operations-dashboard'},[
      h('header',{key:'header',className:'dashboard-header'},[
        moduleTitle('Analytics Overview'),
        this.buildDashboardSalesFilter(sales),
        h('button',{type:'button',className:'kita-button refresh-action',disabled:!!this.state.pendingLoads,onClick:()=>{if(!manager)this.loadCashierRanking(sales.range,true);this.reloadCatalog().catch(error=>this.toast(error.message,'error'));}},this.state.pendingLoads?'Refreshing...':'Refresh Dashboard'),
      ]),
      h('div',{key:'metrics',className:'dashboard-metrics'},[
        kpi('Recorded Sales',peso(sales.total),dashboardRangeLabel(sales.range),COLORS.brand),
        kpi('Units Sold',Number(sales.units).toLocaleString('en-PH'),'For the selected sales period'),
        kpi('Low Stock Items',lowStock.length,lowStock.length?'At or below minimum stock':'Stock levels above minimum',lowStock.length?COLORS.red:COLORS.green),
      ]),
      h('div',{key:'charts',className:'dashboard-chart-grid'},[
        salesHistoryChart(sales,this.state.dashboardPeriod,data.BUSINESS_DATE),
        this.buildProductComparison(sales),
      ]),
      h('div',{key:'operations',className:'dashboard-operations-grid'+(manager?' dashboard-operations-manager':'')},[
        card([heading('Low Stock Products','At or below minimum stock',badge(lowStock.length+' items')),
          h('div',{className:'dashboard-records',tabIndex:0,'aria-label':'Low stock products'},lowStock.length?lowStock.map(p=>h('div',{key:p.id,className:'dashboard-record'},[
            h('div',{className:'dashboard-record-main'},[h('strong',null,p.name),h('p',null,['Available: ',h('b',{className:'dashboard-stock-alert'},String(this.sellableStock(p))),' / Minimum: '+p.minStock+' '+(p.stockUnit||p.unit||'')]),h('small',null,(data.SUPPLIERS||[]).find(s=>String(s.id)===String(p.supplierId))?.name||'Supplier not assigned')]),
            manager?btn('Purchase',this.purchaseLowStock(p.id),'primary'):badge('Low stock'),
          ])):h('p',{role:'status',className:'record-empty'},'No low-stock products.')),
        ]),
        this.buildNearExpiredWidget(manager),
        manager?null:this.buildCashierRanking(sales),
        manager?h('section',{className:'dashboard-pin-panel'},[h('div',{className:'dashboard-pin-caption'},'Manager approval PIN settings'),this.buildManagerPin()]):null,
      ]),
    ]);
  }
  expiringBatches=()=> (this.state.data?.EXPIRING_BATCHES||[]).map(b=>({p:{...b,id:b.productId,batch:b.batchNumber||b.id,lot:b.lotNumber||'-',stock:b.quantityRemaining},days:Math.round((new Date(b.expiryDate)-new Date(this.state.data.BUSINESS_DATE))/86400000)}));
  buildNearExpiredWidget(manager){
    const h=React.createElement, soon=this.expiringBatches();
    return card([
      h('div',{className:'dashboard-panel-heading'},[
        h('div',null,[h('h2',{className:'panel-title'},'Near Expiry Products'),null]),
        badge(soon.length+' batches'),
      ]),
      h('div',{className:'dashboard-records',tabIndex:0,'aria-label':'Near expiry products'},soon.length?soon.map((x,i)=>h('div',{key:x.p.batch+'-'+i,className:'dashboard-record'},[
        h('div',{className:'dashboard-record-main'},[
          h('strong',null,x.p.name),
          h('p',null,'Stock: '+x.p.stock+' / Expiry: '+x.p.expiryDate),
          h('small',null,'Batch: '+x.p.batch),
          h('p',{className:x.days<=0?'dashboard-stock-alert':null},x.days<=0?'Expired - blocked from sale':x.days+' day(s) left'),
        ]),
        manager&&x.days>0&&this.nearExpiryPromotionProduct(this.state.data.PRODUCTS.find(p=>String(p.id)===String(x.p.id)),this.state.data.BUSINESS_DATE)?btn('Create Promotion',this.quickPromoFromNearExpiry(x.p.id),'primary'):badge(x.days<=0?'Expired':'Near expiry'),
      ])):h('p',{role:'status',className:'record-empty'},'Nothing near expiry.')),
      manager?btn('View Near-Expiry Monitoring',()=>{this.setState({screen:'mgrInventory',invTab:'expiry'});this.loadInventoryWorkflows();}):null,
    ]);
  }
  reloadPurchasing=async()=>{
    const requestId=(this.purchaseLoadId||0)+1;this.purchaseLoadId=requestId;
    this.setState({purchaseLoading:true,purchaseError:""});
    try{
      const response=await this.sessionFetch('/api/purchasing',{headers:{Accept:'application/json'},credentials:'same-origin'});
      if(!(response.headers.get('content-type')||'').includes('application/json')){
        if([502,503,504].includes(response.status))throw new Error('The server is taking too long to load purchase records. Please retry in a moment.');
        throw new Error('Unable to load purchase records (HTTP '+response.status+'). Please refresh and try again.');
      }
      const body=await response.json();this.handleSessionResponse(response,body);
      if(!response.ok)throw new Error(body.message||'Unable to load purchasing records.');
      if(this.purchaseLoadId===requestId)this.setState({purchaseData:body});return body;
    }catch(error){if(this.purchaseLoadId===requestId)this.setState({purchaseError:error.message});throw error;}
    finally{if(this.purchaseLoadId===requestId)this.setState({purchaseLoading:false});}
  };
  purchasingState(){
    const h=React.createElement;
    if(this.state.purchaseError)return h('div',{role:'alert',className:'alert'},[this.state.purchaseError,btn('Retry',()=>this.reloadPurchasing().catch(()=>{}))]);
    if(!this.state.purchaseData)return h('p',{role:'status'},[loadingStatus('Loading purchase records...'),btn('Load Records',()=>this.reloadPurchasing().catch(()=>{}))]);
    return null;
  }
  purchaseBatchSummary=id=>{const order=this.state.purchaseData?.orders.find(o=>o.id===id);return [...new Set((order?.receipts||[]).flatMap(r=>r.lines||[]).map(l=>l.batchNumber||l.lotNumber).filter(Boolean))].join(', ')||'Assigned when received';};
  purchaseReportLink=id=>React.createElement('a',{className:'kita-button',href:`/purchase-orders/${encodeURIComponent(id)}/report`,target:'_blank',rel:'noopener'},'View / Print Report');
  productSupplierNames=p=>this.suppliersForProduct(p).map(s=>s.name).sort((a,b)=>a.localeCompare(b)).join(', ')||'Not recorded';
  purchaseSupplier=id=>(this.state.data?.SUPPLIERS||[]).find(s=>String(s.id)===String(id))?.name||'Not recorded';
  purchaseUnit=line=>line.unit||(this.state.data?.PRODUCTS||[]).find(p=>p.id===line.productId)?.stockUnit||(this.state.data?.PRODUCTS||[]).find(p=>p.id===line.productId)?.unit||'Not recorded';
  purchaseFilters(receiving=false,hideStatus=false){
    const h=React.createElement;
    return h('div',{className:'purchase-filters'},[
      h('label',null,['Supplier',h('select',{value:this.state.purchaseSupplierFilter||'',onChange:e=>this.setState({purchaseSupplierFilter:e.target.value})},[h('option',{value:''},'All suppliers'),...(this.state.data?.SUPPLIERS||[]).map(s=>h('option',{key:s.id,value:s.id},s.name))])]),
      !receiving&&!hideStatus?h('label',null,['Status',h('select',{value:this.state.purchaseStatusFilter||'',onChange:e=>this.setState({purchaseStatusFilter:e.target.value})},['','Pending Approval','Approved / Waiting for Delivery','Declined','Completed','Partially Received','Fully Received','Received with Discrepancy','Draft','Closed'].map(s=>h('option',{key:s,value:s},s?statusLabel(s):'All Statuses')))]):null,
      h('label',null,['PO Date From',h('input',{type:'date',value:this.state.purchaseFrom||'',onChange:e=>this.setState({purchaseFrom:e.target.value})})]),
      h('label',null,['PO Date To',h('input',{type:'date',value:this.state.purchaseTo||'',onChange:e=>this.setState({purchaseTo:e.target.value})})]),
      receiving?this.buildReceivingAuditFilter():null,
      btn('Clear Filters',()=>this.setState({purchaseSupplierFilter:'',purchaseStatusFilter:'',purchaseFrom:'',purchaseTo:'',receivingAudit:''})),
      h('button',{className:'kita-button refresh-action',disabled:!!this.state.purchaseLoading,'aria-busy':!!this.state.purchaseLoading,onClick:()=>this.reloadPurchasing().catch(()=>{})},this.state.purchaseLoading?'Refreshing...':'Refresh')
    ]);
  }
  filterPurchases=(records,ignoreStatus=false)=>records.filter(r=>{
    const supplier=r.supplierId??r.lines?.[0]?.supplierId,date=String(r.request?.dateRequested||r.dateRequested||r.created||'').slice(0,10);
    return (!this.state.purchaseSupplierFilter||String(supplier)===this.state.purchaseSupplierFilter)&&(ignoreStatus||!this.state.purchaseStatusFilter||purchaseStatusGroup(r.status)===purchaseStatusGroup(this.state.purchaseStatusFilter))&&(!this.state.purchaseFrom||date>=this.state.purchaseFrom)&&(!this.state.purchaseTo||date<=this.state.purchaseTo);
  });
  // Approved and Rejected tabs: the request decided last comes first. Records without a review time keep the usual order below.
  latestReviewedFirst=records=>{const approved=r=>String(r.approved_at||r.reviewed_at||'').replace('T',' ');return this.recentPurchasesFirst(records).sort((a,b)=>approved(b).localeCompare(approved(a)));};
  recentPurchasesFirst=records=>{const date=r=>String(r.request?.dateRequested||r.sourceRequest?.dateRequested||r.dateRequested||r.created||'').slice(0,10),number=r=>Number(String(r.id||'').match(/\d+$/)?.[0]||0);return records.slice().sort((a,b)=>date(b).localeCompare(date(a))||number(b)-number(a));};
  submitPurchase=async()=>{
    if(this.purchaseBusy)return;
    const supplierId=Number(this.state.newReqSupplier);
    if(!Number.isInteger(supplierId)||supplierId<=0){this.toast('Select a supplier before submitting the purchase request.','error');return;}
    const lines=this.state.newReqCart.map(l=>({productId:l.productId,qty:Number(l.qty),unitCost:l.unitCost??(this.state.data.PRODUCTS.find(p=>p.id===l.productId)?.unitPrice||0),supplierId,orderUnit:l.orderUnit||this.purchaseUnit(l),...(this.requestUsesPackage(l)?{stockUnitsPerOrder:Number(l.stockUnitsPerOrder??l.piecesPerBox)}:{})}));
    markFields(lines.flatMap((l,i)=>[['cart-qty-'+i,Number.isInteger(l.qty)&&l.qty>0?'':'Enter a whole quantity above zero.'],['cart-pieces-'+i,Object.hasOwn(l,'stockUnitsPerOrder')&&(!Number.isInteger(l.stockUnitsPerOrder)||l.stockUnitsPerOrder<1)?'Required':''],['cart-cost-'+i,this.validAmount(String(l.unitCost))&&Number(l.unitCost)>0?'':'Enter a cost above zero.']]));
    if(lines.some(l=>Object.hasOwn(l,'stockUnitsPerOrder')&&(!Number.isInteger(l.stockUnitsPerOrder)||l.stockUnitsPerOrder<1||l.qty*l.stockUnitsPerOrder>1000000))){this.toast('Enter a positive whole number of stock units per package. Total stock units cannot exceed 1,000,000.','error');return;}
    if(!lines.length||lines.some(l=>!l.supplierId||!Number.isInteger(l.qty)||l.qty<=0)||new Set(lines.map(l=>l.supplierId)).size!==1){this.toast('Add positive whole quantities and select one supplier for this PO.','error');return;}
    if(!await this.requestConfirmation('Submit this purchase request with '+lines.length+' item(s) for approval?',{title:'Submit Purchase Request',confirmLabel:'Submit'}))return;
    if(this.purchaseBusy)return;
    this.purchaseBusy=true;
    // The database assigns the PO number; retain a separate retry key after network errors.
    this.purchaseSubmissionKey=this.purchaseSubmissionKey||crypto.randomUUID();
    try{
      const result=await this.authPost('/api/purchase-requests',{submissionKey:this.purchaseSubmissionKey,category:this.state.newReqCart[0].category,notes:this.state.purchaseNotes||'',lines});
      this.purchaseSubmissionKey=null;this.setState({newReqCart:[],purchaseNotes:'',purchaseExpectedDate:'',screen:'mgrRequestView'});this.toast(result.message+' '+result.id);
      await this.reloadPurchasing();
    }catch(error){this.toast(error.message,'error');}finally{this.purchaseBusy=false;}
  };
  savePurchaseSupplier=async()=>{
    if(this.supplierSaving)return;
    const named=String(this.state.purchaseSupplierDraft?.name||'').trim();markFields([['quick-name',named?'':'Supplier name is required.']]);if(!named)return;
    if(!await this.requestConfirmation('Add supplier '+named+'?',{title:'Add Supplier',confirmLabel:'Add'}))return;
    if(this.supplierSaving)return;
    this.supplierSaving=true;
    try{const result=await this.authPost('/api/suppliers',this.state.purchaseSupplierDraft||{});this.setState({newReqSupplier:String(result.supplier.id),purchaseSupplierOpen:false,purchaseSupplierDraft:{}});await this.reloadCatalog();this.toast(result.message);}
    catch(error){this.toast(error.message,'error');}finally{this.supplierSaving=false;}
  };
  purchaseQuickForm(kind){
    const h=React.createElement,f=this.state.purchaseSupplierDraft||{};
    return card([sectionTitle('Add Supplier'),...[['name','Supplier Name *'],['contact','Contact Person'],['phone','Contact Number'],['email','Email (Optional)'],['address','Address']].map(([name,label])=>h('label',{key:name},[label,h('input',{'data-field':'quick-'+name,value:f[name]||'',onChange:e=>this.setState({purchaseSupplierDraft:{...f,[name]:e.target.value}})})])),btn('Save Supplier',this.savePurchaseSupplier),btn('Cancel',()=>this.setState({purchaseSupplierOpen:false}))]);
  }
  buildPurchaseRequests(){
    const h=React.createElement,s=this.state,tab=s.screen==='mgrRequestView'?'view':s.screen==='mgrPurchaseHistory'?'history':'create';
    if(tab==='history')return this.buildPurchaseHistory();
    if(tab==='view'){
      const state=this.purchasingState();if(state)return state;
      return h('div',{className:'purchase-requests-page'},[moduleTitle('Purchase Requests'),this.purchaseFilters(),
        this.recordTable('purchase-requests',['PO No.','Request Date','Supplier','Items','Status','Admin Notes / Rejection Reason','Actions'],this.recentPurchasesFirst(this.filterPurchases(s.purchaseData.requests)).map(r=>tr([td(r.id),td(r.requested_at||r.dateRequested),td(r.supplierName||this.purchaseSupplier(r.lines[0]?.supplierId)),td(r.lines.length),td(badge(r.status)),td(r.disapprovalReason||r.adminNote||''),td(this.purchaseRequestActions(r))],r.id))),
        this.purchaseRequestDetails(),this.purchaseReviewDetails()
      ]);
    }
    if(!s.data)return h('p',null,loadingStatus('Loading inventory and suppliers...'));
    return h('div',{className:'purchase-create-page'},[
      h('header',{className:'purchase-create-header'},[moduleTitle('Create Purchase Request')]),
      h('section',{className:'po-cart-panel'},[
        h('div',{className:'po-cart-toolbar'},[h('h3',null,'Items'),btn('+ Add Items',this.openItemPicker,'primary')]),
        table(['Product Name','Supplier','Category','Quantity','Purchase Unit','Cost per Stock Unit (₱)','Subtotal (₱)','Actions'],s.newReqCart.map((l,i)=>tr([
          td(l.name),td(this.purchaseSupplier(s.newReqSupplier)),td(l.category),td(h('input',{'aria-label':'Quantity for '+l.name,'data-field':'cart-qty-'+i,type:'number',min:1,step:1,value:l.qty,onChange:this.setReqCartQty(i)})),td(this.buildRequestUnit(l,i)),
          td(h('input',{'aria-label':'Cost per stock unit for '+l.name,'data-field':'cart-cost-'+i,type:'number',min:0,step:'0.01',value:l.unitCost??(s.data.PRODUCTS.find(p=>p.id===l.productId)?.unitPrice||0),onChange:e=>this.setState({newReqCart:s.newReqCart.map((line,n)=>n===i?{...line,unitCost:e.target.value}:line)})})),
          td(peso(Number(l.qty)*(this.requestUsesPackage(l)?Number(l.stockUnitsPerOrder??l.piecesPerBox)||0:1)*Number(l.unitCost??s.data.PRODUCTS.find(p=>p.id===l.productId)?.unitPrice??0))),td(btn('Remove',this.removeReqLine(i),'danger'))
        ],i)),'No items yet. Use Add Items to start.'),
        s.newReqCart.length?h('p',{className:'po-cart-total'},'Total: '+peso(s.newReqCart.reduce((sum,l)=>sum+(Number(l.qty)*(this.requestUsesPackage(l)?Number(l.stockUnitsPerOrder??l.piecesPerBox)||0:1)*Number(l.unitCost??s.data.PRODUCTS.find(p=>p.id===l.productId)?.unitPrice??0)),0))):null
      ]),
      h('label',{className:'purchase-notes'},['Purchase Notes',h('textarea',{value:s.purchaseNotes||'',placeholder:'Add special instructions, delivery terms, or internal notes for this order...',maxLength:2000,onChange:e=>this.setState({purchaseNotes:e.target.value})})]),
      h('footer',{className:'purchase-create-footer'},[btn('Clear Form',()=>{this.purchaseSubmissionKey=null;this.setState({newReqCart:[],newReqSupplier:'',purchaseNotes:'',purchaseExpectedDate:'',purchaseCartSearch:''});}),btn('Submit Purchase Request',this.submitPurchase,'primary')]),
      s.itemPickerOpen?this.buildItemPickerModal():null,s.categoryModalOpen?this.buildCategoryModal():null
    ]);
  }
  purchaseRequestDetails(){
    const h=React.createElement,r=this.state.purchaseData?.requests.find(r=>r.id===this.state.purchaseRequestDetail);if(!r)return null;
    const close=()=>this.setState({purchaseRequestDetail:null});
    return h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'purchase-details-title',
      ref:node=>{if(node&&!node.open)node.showModal();},
      onCancel:e=>{e.preventDefault();close();},
      onClick:e=>{if(e.target===e.currentTarget){const rect=e.currentTarget.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();}}
    },[h('header',{className:'po-dialog-header'},[h('h2',{id:'purchase-details-title'},r.id),badge(r.status),h('button',{type:'button',className:'kita-button','aria-label':'Close purchase request',autoFocus:true,onClick:close},'Close')]),
      h('div',{className:'po-dialog-body'},[this.purchaseSummary([['Supplier',r.supplierName||this.purchaseSupplier(r.lines[0]?.supplierId)],['PO Date',String(r.requested_at||r.dateRequested||'').slice(0,10)],['Requested By',r.requestedBy]]),
        this.buildPurchaseTracking(r),
        r.poId?this.purchaseSummary([['Received Batches',this.purchaseBatchSummary(r.poId)],['Reviewed by',r.approvedBy]]):null,
        h('div',{className:'purchase-details-table'},table(['Product Name','Category','Quantity','Unit','Unit Cost (₱)','Total (₱)'],r.lines.map(l=>tr([td(l.name),td(l.category),td(this.requestUsesPackage(l)&&Number(l.piecesPerBox)>0?this.requestUnitSummary(l,true):l.confirmedQty??l.qty),td(this.purchaseUnit(l)),td(peso(l.unitCost)),td(peso(Number(l.confirmedQty??l.qty)*Number(l.unitCost||0)))],l.id)))),
        h('p',{className:'po-cart-total'},'Total: '+peso(r.lines.reduce((sum,l)=>sum+Number(l.confirmedQty??l.qty)*Number(l.unitCost||0),0)))]),
      h('footer',{className:'dialog-actions'},[...this.purchaseReviewActions(r),r.poId?h('a',{className:'kita-button',href:'/purchase-orders/'+encodeURIComponent(r.poId)+'/order',target:'_blank',rel:'noopener'},'Print Supplier PO'):null,r.poId?this.purchaseReportLink(r.poId):null])]);
  }
  requestUnitLabel=line=>{const unit=line.orderUnit||this.purchaseUnit(line);return ['piece','pieces'].includes(unit.toLowerCase())?'Pieces':unit;};
  requestUnitSummary=(line,mixed=false)=>{
    const h=React.createElement,quantity=Number(line.confirmedQty??line.qty),unit=line.orderUnit||this.purchaseUnit(line),factor=Number(line.piecesPerBox);
    if(this.requestUsesPackage(line)&&factor>0){
      const packages=Math.floor(quantity/factor),remainder=quantity%factor;
      return h('div',null,[h('div',null,packages+' '+unit+(remainder?' + '+remainder+' '+this.purchaseUnit(line):'')),h('small',null,factor+' '+this.purchaseUnit(line)+' per '+unit)]);
    }
    const label=['piece','pieces'].includes(unit.toLowerCase())?'Pieces':unit;
    return h('div',null,[h('div',null,mixed?quantity+' '+label.toLowerCase():quantity)]);
  };
  purchaseReviewChanged=(record,lines=this.state.purchaseReviewLines)=>{const normalized=items=>(items||[]).map(l=>[String(l.productId),Number(l.confirmedQty??l.qty)]).sort((a,b)=>a[0].localeCompare(b[0]));return JSON.stringify(normalized(record.lines))!==JSON.stringify(normalized(lines));};
  reviewPurchase=async(record,action)=>{
    if(this.reviewBusy)return;
    const note=this.state.approvalNoteDraft[record.id]||'';
    if(action==='disapproved'&&!note.trim()){markFields([['reviewReason','Rejection reason is required.']]);this.setState({purchaseReviewError:'Enter a rejection reason.'});return;}
    const lines=(this.state.purchaseReviewId===record.id?this.state.purchaseReviewLines:record.lines).map(l=>({productId:l.productId,qty:Number(l.confirmedQty??l.qty)}));
    const edited=this.purchaseReviewChanged(record,lines);
    if(action==='modify'&&!edited)return;
    if(action!=='disapproved'&&edited&&!note.trim()){markFields([['reviewReason','Reason is required for changes.']]);this.setState({purchaseReviewError:'Enter a reason for changing purchase quantities or removing items.'});return;}
    if(action!=='disapproved'&&(!lines.length||lines.some(l=>!Number.isInteger(l.qty)||l.qty<=0))){this.setState({purchaseReviewError:'Keep at least one item with positive whole quantities.'});return;}
    if(!await this.requestConfirmation((action==='disapproved'?'Disapprove':action==='modify'?'Save the changes to':'Approve')+' purchase request '+record.id+'?',{title:action==='disapproved'?'Disapprove Request':action==='modify'?'Save Changes':'Approve Request',confirmLabel:action==='disapproved'?'Disapprove':action==='modify'?'Save':'Approve',danger:action==='disapproved'}))return;
    if(this.reviewBusy)return;
    this.reviewBusy=true;this.setState({purchaseReviewSaving:record.id,purchaseReviewAction:action,purchaseReviewError:''});
    try{const result=await this.authPost(`/api/purchase-requests/${encodeURIComponent(record.id)}`,{action,note,revision:record.revision,...(action==='disapproved'?{}:{lines})},'PATCH');this.setState({purchaseReviewId:null,purchaseReviewRecord:null,purchaseReviewLines:[]});this.toast(result.message);await Promise.all([this.reloadPurchasing(),this.reloadCatalog()]);}
    catch(error){this.setState({purchaseReviewError:error.message});}finally{this.reviewBusy=false;this.setState({purchaseReviewSaving:null,purchaseReviewAction:null});}
  };
  requestReceivingBudget=async(order)=>{
    if(this.budgetBusy)return;
    const draft=this.state.receivingBudgetDraft||{};
    if(!this.validAmount(draft.amount)||Number(draft.amount)<=0||!String(draft.reason||'').trim()){this.setState({receiveError:'Enter the additional amount and explain the price increase.'});return;}
    if(!await this.requestConfirmation('Request an additional budget of '+peso(Number(draft.amount))+' for '+order.id+'? It needs Admin approval.',{title:'Request Budget',confirmLabel:'Submit'}))return;
    if(this.budgetBusy)return;
    this.budgetBusy=true;this.setState({budgetSaving:true,receiveError:''});
    try{const result=await this.authPost(`/api/purchase-orders/${encodeURIComponent(order.id)}/budget-requests`,{requestKey:draft.key||crypto.randomUUID(),version:this.state.receiveVersion,amount:Number(draft.amount),reason:draft.reason});this.toast(result.message);await this.reloadPurchasing();}
    catch(error){this.setState({receiveError:error.message});}finally{this.budgetBusy=false;this.setState({budgetSaving:false});}
  };
  reviewReceivingBudget=async(entry,action)=>{
    if(this.budgetBusy)return;
    {const label=String(action||'').toLowerCase().startsWith('rej')?'Reject':'Approve';if(!await this.requestConfirmation(label+' this budget request?',{title:label+' Budget Request',confirmLabel:label,danger:label==='Reject'}))return;}
    if(this.budgetBusy)return;
    this.budgetBusy=true;this.setState({budgetSaving:true});
    try{const result=await this.authPost(`/api/purchase-budget-requests/${entry.id}`,{action},'PATCH');this.toast(result.message);await this.reloadPurchasing();}
    catch(error){this.setState({purchaseReviewError:error.message});}finally{this.budgetBusy=false;this.setState({budgetSaving:false});}
  };
  buildReceivingBudgetReviews(){
    const h=React.createElement,entries=(this.state.purchaseData?.orders||[]).flatMap(o=>(o.budgetRequests||[]).filter(r=>r.status==='Pending').map(r=>({...r,order:o})));
    if(!entries.length)return null;
    return h('section',{className:'sa-panel'},[h('h2',null,'Additional Receiving Amounts'),null,...entries.map(r=>h('div',{key:r.id,className:'purchase-budget-review'},[h('strong',null,r.poId+' · '+peso(r.amount)),h('p',null,r.reason),h('small',null,'Remaining approved balance: '+peso(r.order.receivingBalance)),h('div',{className:'purchase-actions'},['Declined'].map(action=>h('button',{type:'button',className:'kita-button',disabled:!!this.state.budgetSaving,onClick:()=>this.reviewReceivingBudget(r,action)},action==='Approved'?'Approve additional amount':'Reject')))]))]);
  }
  requestUsesPackage=line=>{const stock=this.purchaseUnit(line),unit=line.orderUnit||stock;return unit!==stock&&!(['piece','pieces'].includes(stock.toLowerCase())&&unit==='Piece');};
  canReviewPurchase=r=>['admin','superadmin','super_admin'].includes(this.state.role)&&!r.poId&&['Pending','Pending Approval','Proceed to Purchase'].includes(r.status);
  openPurchaseReview=(r,mode)=>this.setState({purchaseReviewError:'',purchaseRequestDetail:null,purchaseReviewRecord:r.id,purchaseReviewMode:mode,purchaseReviewId:mode==='edit'?r.id:null,purchaseReviewLines:mode==='edit'?r.lines.map(l=>({...l})):[]});
  purchaseReviewActions(r){
    return this.canReviewPurchase(r)?[['edit','Edit','primary'],['approved','Approve','green'],['disapproved','Reject','danger']].map(([mode,label,variant])=>{
      const action=btn(label,()=>this.openPurchaseReview(r,mode),variant);
      return React.createElement(action.type,{...action.props,disabled:!!this.state.purchaseReviewSaving},label);
    }):[];
  }
  purchaseRequestActions(r){return [btn('View',()=>this.setState({purchaseRequestDetail:r.id}),'primary')];}
  purchaseReviewDetails(){
    const h=React.createElement,r=this.state.purchaseData?.requests.find(r=>r.id===this.state.purchaseReviewRecord);
    if(!r||!this.canReviewPurchase(r))return null;
    const mode=this.state.purchaseReviewMode,editing=mode==='edit';
    const reviewing=this.state.purchaseReviewId===r.id,lines=reviewing?this.state.purchaseReviewLines:r.lines;
    const close=()=>{if(!this.state.purchaseReviewSaving)this.setState({purchaseReviewRecord:null,purchaseReviewId:null,purchaseReviewLines:[]});};
    return h('dialog',{className:'purchase-details-dialog','aria-labelledby':'purchase-review-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('h2',{id:'purchase-review-title'},(editing?'Edit':mode==='approved'?'Approve':'Reject')+' Purchase Request'),
      h('fieldset',{className:'sa-panel purchase-review',disabled:!!this.state.purchaseReviewSaving},[
        h('h2',null,r.id),h('p',null,`${r.supplierName||this.purchaseSupplier(r.lines[0]?.supplierId)} | ${r.requestedBy} | ${r.requested_at||r.dateRequested}`),h('p',null,r.notes||''),
        table(['Product Name','Category','Requested','Review Quantity','Stock Unit','Unit Cost (₱)','Total (₱)',...(reviewing?['Actions']:[])],lines.map((l,i)=>tr([td(l.name),td(l.category),td(l.qty),td(this.state.purchaseReviewId===r.id?h('input',{'aria-label':'Review quantity for '+l.name,type:'number',min:1,step:1,value:l.confirmedQty??l.qty,onChange:e=>this.setState(s=>({purchaseReviewLines:s.purchaseReviewLines.map((line,n)=>n===i?{...line,confirmedQty:e.target.value}:line)}))}):l.confirmedQty??l.qty),td(this.purchaseUnit(l)),td(peso(l.unitCost)),td(peso(Number(l.confirmedQty??l.qty)*Number(l.unitCost||0))),...(reviewing?[td(btn('Remove',()=>this.setState(s=>({purchaseReviewLines:s.purchaseReviewLines.filter((_,n)=>n!==i)})),'danger'))]:[])],l.id))),
        h('p',{className:'po-cart-total'},'Total: '+peso(lines.reduce((sum,l)=>sum+Number(l.confirmedQty??l.qty)*Number(l.unitCost||0),0))),
        h('label',{className:'purchase-notes'},['Review reason (required when changing quantities, removing items, or rejecting)',h('textarea',{maxLength:2000,'data-field':'reviewReason',placeholder:'Explain why this request needs to change',value:this.state.approvalNoteDraft[r.id]||'',onChange:this.setApprovalNote(r.id)})]),
        this.state.purchaseReviewError?h('p',{className:'form-error',role:'alert'},this.state.purchaseReviewError):null,
        h('div',{className:'purchase-actions','aria-busy':!!this.state.purchaseReviewSaving},[
          h('button',{type:'button',className:'kita-button',disabled:!!this.state.purchaseReviewSaving,onClick:close},'Cancel'),
          h('button',{type:'button',className:'kita-button kita-button--primary',disabled:!!this.state.purchaseReviewSaving||(editing&&!this.purchaseReviewChanged(r)),onClick:()=>this.reviewPurchase(r,editing?'modify':mode)},this.state.purchaseReviewSaving?'Saving...':editing?'Save Changes':mode==='approved'?'Confirm approval':'Confirm rejection'),
          this.state.purchaseReviewSaving===r.id?h('span',{role:'status'},'Updating purchase request. Please wait.'):null
        ])
      ])
    ]);
  }
  buildAdminRequestTabs(){
    return React.createElement('div',{className:'inventory-view-tabs','aria-label':'Purchase request views'},[['admPurchasedOrders','All Requests'],['admForwarded','Approved'],['admDisapproved','Rejected']].map(([key,label])=>
      React.createElement('button',{key,type:'button',className:'kita-button kita-button--'+(this.state.screen===key?'primary':'ghost'),'data-action-tone':this.state.screen===key?'blue':'outline','aria-pressed':this.state.screen===key,onClick:this.goScreen(key)},label)));
  }
  buildPurchaseReview(){
    const h=React.createElement,state=this.purchasingState();if(state)return state;
    const requests=this.recentPurchasesFirst(this.filterPurchases(this.state.purchaseData.requests));
    return h('div',{className:'purchase-requests-page'},[moduleTitle('Purchase Requests'),this.buildAdminRequestTabs(),this.purchaseFilters(),this.buildReceivingBudgetReviews(),this.buildStockReceiptHistory(true),
      this.recordTable('purchase-review',['PO No.','Request Date','Supplier','Requested By','Items','Total Cost','Status','Actions'],requests.map(r=>tr([td(r.id),td(r.requested_at||r.dateRequested),td(r.supplierName||this.purchaseSupplier(r.lines[0]?.supplierId)),td(r.requestedBy),td(r.lines.length),td(peso(r.lines.reduce((sum,l)=>sum+Number(l.confirmedQty??l.qty)*Number(l.unitCost||0),0))),td(badge(r.status)),td(this.purchaseRequestActions(r))],r.id))),this.purchaseRequestDetails(),this.purchaseReviewDetails()
    ]);
  }
  openPurchaseReceiving=order=>this.setState({purchaseReceivingId:order.id,receiveError:'',inspectionErrors:{},inspectionReview:false,inspection:{requestKey:crypto.randomUUID(),primaryPo:order.id,supplierId:Number(order.supplierId),deliveryDate:this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10),supplierReference:'',notes:'',entries:order.lines.filter(l=>this.carryoverAvailable(l)>0).map(l=>this.newInspectionEntry(order,l,'current'))}});

  receivingDraft=()=>Object.fromEntries(['receiveVersion','receiveQty','receiveDamaged','receiveDamageReasons','receiveSubstitutes','receiveReasons','receivePrices','receiveCosts','receiveExpiries','receiveManufactured','receiveNotes','receivePaymentDueDate','receiveSupplierDocument'].map(k=>[k,this.state[k]]));
  emptyReceivingDraft=order=>({receiveVersion:order.receivingVersion,receiveQty:{},receiveDamaged:{},receiveDamageReasons:{},receiveSubstitutes:{},receiveReasons:{},receivePrices:{},receiveCosts:{},receiveExpiries:{},receiveManufactured:{},receiveNotes:'',receivePaymentDueDate:'',receiveSupplierDocument:''});
  switchReceivingPO=id=>{
    const order=this.state.purchaseData.orders.find(o=>o.id===id);if(!order||this.receivingBusy)return;
    const drafts={...this.state.receivingDrafts,[this.state.purchaseReceivingId]:this.receivingDraft()};
    this.setState({...this.emptyReceivingDraft(order),...(drafts[id]||{}),receivingDrafts:drafts,purchaseReceivingId:id,receiveItemId:null,receiveError:'',receivingBudgetDraft:{key:crypto.randomUUID(),amount:'',reason:''}});
  };
  receivingDeliveryOrders=()=>{
    const drafts={...this.state.receivingDrafts,[this.state.purchaseReceivingId]:this.receivingDraft()},products=this.state.productsLocal||this.state.data?.PRODUCTS||[];
    return Object.entries(drafts).map(([poId,d])=>{
      const order=this.state.purchaseData.orders.find(o=>o.id===poId);if(!order)return null;
      const lines=order.lines.filter(l=>String(d.receiveQty?.[l.productId]??'').trim()!==''||String(d.receiveDamaged?.[l.productId]??'').trim()!=='').map(l=>{
        const id=l.productId,product=products.find(p=>String(p.id)===String(d.receiveSubstitutes?.[id]||id));
        return {productId:Number(id),substituteProductId:Number(d.receiveSubstitutes?.[id])||null,substitutionReason:d.receiveReasons?.[id]||null,qty:Number(d.receiveQty?.[id]||0),damagedQty:Number(d.receiveDamaged?.[id]||0),damageReason:d.receiveDamageReasons?.[id]||null,unitCost:d.receiveCosts?.[id]??l.unitCost,sellingPrice:d.receivePrices?.[id]??product?.price??'',expiryDate:d.receiveExpiries?.[id]||null,manufacturedDate:d.receiveManufactured?.[id]||null};
      }).filter(l=>l.qty!==0||l.damagedQty!==0);
      return {poId,version:d.receiveVersion,notes:d.receiveNotes||'',paymentDueDate:d.receivePaymentDueDate||null,supplierDocument:d.receiveSupplierDocument||null,lines};
    }).filter(o=>o&&o.lines.length);
  };
  confirmPurchaseReceiving=async()=>{
    if(this.receivingBusy)return;
    const order=this.state.purchaseData.orders.find(o=>o.id===this.state.purchaseReceivingId),orders=this.receivingDeliveryOrders(),lines=orders.flatMap(o=>o.lines);
    if(!lines.length){this.setState({receiveError:'Enter accepted or damaged quantities for at least one product.'});return;}
    if(lines.some(l=>!Number.isInteger(l.qty)||l.qty<0||!Number.isInteger(l.damagedQty)||l.damagedQty<0)){this.setState({receiveError:'Quantities must be non-negative whole numbers.'});return;}
    if(lines.some(l=>!this.validAmount(l.unitCost)||!this.validAmount(l.sellingPrice)||Number(l.sellingPrice)<=0)){this.setState({receiveError:'Enter valid cost and selling prices (greater than zero) for all included items.'});return;}
    if(!await this.requestConfirmation('Confirm this delivery for '+orders.length+' PO(s)? All entered items share one receiving Batch. Each item stays under its original PO. Updated selling prices apply to remaining stock; previous batch costs stay unchanged.'))return;
    this.receivingBusy=true;this.setState({receivingSaving:true,receiveError:''});
    try{
      const result=await this.authPost('/api/receiving-deliveries',{requestKey:this.state.receiveDeliveryKey,supplierId:Number(order.supplierId),receivedDate:this.state.receiveDate,orders});
      this.setState({purchaseReceivingId:null,receivingDrafts:{},lastReceivedPo:order.id,lastDeliveryBatch:result.batchNumber});this.toast(result.message);await Promise.all([this.reloadPurchasing(),this.reloadCatalog()]);
    }catch(error){this.setState({receiveError:error.message});}finally{this.receivingBusy=false;this.setState({receivingSaving:false});}
  };
  receivingTarget=id=>this.state.receiveSubstitutes?.[id]||id;
  receivingStock=id=>Number((this.state.productsLocal||this.state.data?.PRODUCTS||[]).find(p=>String(p.id)===String(this.receivingTarget(id)))?.stock||0);
  receivingCost=id=>this.state.receiveCosts?.[id]??this.state.purchaseData?.orders.find(o=>o.id===this.state.purchaseReceivingId)?.lines.find(l=>String(l.productId)===String(id))?.unitCost??'';
  receivingPrice=id=>this.state.receivePrices?.[id]??((this.state.productsLocal||this.state.data?.PRODUCTS||[]).find(p=>String(p.id)===String(this.receivingTarget(id)))?.price??'');
  buildReceivingSubstitution(line){
    const h=React.createElement,id=line.productId,selected=this.state.receiveSubstitutes?.[id]||'';
    const candidates=(this.state.productsLocal||this.state.data?.PRODUCTS||[]).filter(p=>String(p.id)!==String(id)&&p.status==='Active'&&!p.archivedAt&&Number(p.unitPrice)<=Number(line.unitCost)&&(p.stockUnit||p.unit)===line.unit);
    return h('div',{className:'receiving-substitution'},[
      h('select',{'aria-label':'Substitute for '+line.name,value:selected,disabled:Number(line.deliveredQty||0)>=Number(line.orderedQty),onChange:e=>{const value=e.target.value,p=candidates.find(p=>String(p.id)===value);this.setState(s=>({receiveSubstitutes:{...s.receiveSubstitutes,[id]:value},receiveCosts:{...s.receiveCosts,[id]:p?p.unitPrice:line.unitCost},receivePrices:{...s.receivePrices,[id]:p?p.price:undefined},receiveReasons:{...s.receiveReasons,[id]:value?'missing':''}}));}},[h('option',{value:''},'Receive original product'),...candidates.map(p=>h('option',{key:p.id,value:p.id},p.name+' — '+peso(p.unitPrice)))]),
      selected?h('select',{'aria-label':'Replacement reason for '+line.name,value:this.state.receiveReasons?.[id]||'missing',onChange:e=>this.setState(s=>({receiveReasons:{...s.receiveReasons,[id]:e.target.value}}))},[h('option',{value:'missing'},'Missing item replacement'),h('option',{value:'damaged'},'Damaged item replacement')]):null,
      h('small',null,'Maximum unit cost: '+peso(line.unitCost))
    ]);
  }
  buildReceivingFields(line){
    const h=React.createElement,id=line.productId;
    return [['receiveCosts','Unit Cost','number'],['receivePrices','Selling Price','number'],['receiveExpiries','Expiry date','date'],['receiveManufactured','Manufacturing date (optional)','date'],['receiveLots','Lot number (optional)','text']].map(([field,label,type])=>td(h('input',{
      'aria-label':label+' for '+line.name,type,style:{minWidth:type==='date'?145:120},
      ...(type==='number'?{min:0,step:'0.01'}:{}),...(field==='receiveManufactured'?{max:this.state.receiveDate}:field==='receiveExpiries'?{min:this.state.receiveDate}:{}),
      value:field==='receiveCosts'?this.receivingCost(id):field==='receivePrices'?this.receivingPrice(id):(this.state[field]?.[id]??''),
      onChange:e=>this.setState(s=>({[field]:{...s[field],[id]:e.target.value}}))
    })));
  }
  matchesReceivingAudit(order,filter){
    const receipts=order.receipts||[];
    const missing=receipts.some(r=>{const checks=(this.state.purchaseData?.inspections||[]).filter(i=>i.receiptId===r.id);return checks.length?checks.some(i=>Number(i.missing)>0):/missing/i.test(r.discrepancyType||'')||(!r.discrepancyType&&(order.lines||[]).some(l=>this.receivingOutstanding(l)>0));});
    const damaged=receipts.some(r=>/damag/i.test(r.discrepancyType||'')||(r.lines||[]).some(l=>/damag/i.test(l.conditionText||'')));
    const flagged=missing||damaged||receipts.some(r=>r.discrepancy)||order.status==='Received with Discrepancy';
    return !filter||(filter==='missing'?missing:filter==='damaged'?damaged:filter==='none'?!flagged:flagged);
  }
  receivingOutstanding=line=>Math.max(0,Number(line.orderedQty)-Number(line.deliveredQty||0)-Number(line.resolvedQty||0));
  originalShortage=line=>Math.max(0,this.receivingOutstanding(line)-(this.state.purchaseData?.carryovers||[]).filter(a=>Number(a.targetLine)===Number(line.id)).reduce((sum,a)=>sum+Number(a.quantity)-Number(a.receivedQty)-Number(a.releasedQty),0));
  carryoverAvailable=line=>Math.max(0,this.receivingOutstanding(line)-(this.state.purchaseData?.carryovers||[]).filter(a=>Number(a.sourceLine)===Number(line.id)).reduce((sum,a)=>sum+Number(a.quantity)-Number(a.receivedQty)-Number(a.releasedQty),0));
  saveCarryover=async()=>{
    if(this.carryoverBusy)return;
    const f=this.state.carryoverForm;if(!f)return;
    if(!await this.requestConfirmation('Save this carryover for the unreceived units of '+f.sourcePo+'?',{title:'Save Carryover',confirmLabel:'Save'}))return;
    if(this.carryoverBusy)return;
    this.carryoverBusy=true;this.setState({carryoverSaving:true});
    try{const result=await this.authPost('/api/purchase-orders/'+encodeURIComponent(f.sourcePo)+'/carryovers',f);this.setState({carryoverForm:null});await this.reloadPurchasing();this.toast(result.message);}catch(e){this.toast(e.message,'error');}finally{this.carryoverBusy=false;this.setState({carryoverSaving:false});}
  };
  releaseCarryover=async id=>{
    if(!await this.requestConfirmation('Release only the unreceived units back to the original shortage?'))return;
    try{const result=await this.authPost('/api/receiving-carryovers/'+id+'/release',{});await this.reloadPurchasing();this.toast(result.message);}catch(e){this.toast(e.message,'error');}
  };
  buildCarryoverPanel(){
    const h=React.createElement,entries=this.state.purchaseData?.carryovers||[];
    if(!entries.length)return null;
    return h('details',{className:'carryover-panel'},[h('summary',null,'Earlier Shortage Links'),null,this.recordTable('carryover-history',['Original PO','Linked PO','Received','Still Allocated','Actions'],entries.map(a=>tr([td(a.sourcePo),td(a.targetPo),td(a.receivedQty),td(Number(a.quantity)-Number(a.receivedQty)-Number(a.releasedQty)),td(Number(a.quantity)>Number(a.receivedQty)+Number(a.releasedQty)?btn('Release Unreceived',()=>this.releaseCarryover(a.id)):null)],a.id)))]);
  }
  // Products a supplier sells: explicit links plus products that name it as their main supplier.
  activeCategoryNames=()=>(this.state.data?.CATEGORIES||[]).filter(c=>!c.archivedAt&&c.status!=='Archived').map(c=>c.name).sort((a,b)=>a.localeCompare(b));
  supplierCategoryNames=supplier=>[...new Set([...(supplier?.categories||[]),...this.supplierProductRows(supplier).map(r=>r.product.category||'Uncategorized')])].sort((a,b)=>a.localeCompare(b));
  supplierProductRows=supplier=>{
    const products=this.state.data?.PRODUCTS||[],links=new Map((supplier?.products||[]).map(l=>[String(l.productId),l]));
    products.filter(p=>String(p.supplierId)===String(supplier?.id)).forEach(p=>{if(!links.has(String(p.id)))links.set(String(p.id),{productId:p.id,costPrice:null,preferred:false});});
    return [...links.values()].map(l=>({link:l,product:products.find(p=>String(p.id)===String(l.productId))})).filter(r=>r.product);
  };
  buildSupplierCategories(supplierId){
    const h=React.createElement,supplier=((this.state.suppliersLocal||this.state.data?.SUPPLIERS)||[]).find(x=>String(x.id)===String(supplierId));
    const groups=new Map((supplier?.categories||[]).map(n=>[n,[]]));this.supplierProductRows(supplier).forEach(r=>{const key=r.product.category||'Uncategorized';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);});
    const adding=this.state.supplierCategoryAdd,explicit=new Set(supplier?.categories||[]);
    const names=[...groups.keys()].sort((a,b)=>a.localeCompare(b)),open=this.state.supplierCategoryView;
    const rows=open&&groups.get(open)||[];
    return h('section',{className:'supplier-performance'},[
      h('div',{className:'page-toolbar'},[btn('+ Add Category',()=>this.setState({supplierCategoryAdd:[]}),'primary')]),
      this.recordTable('supplier-categories-'+supplierId,['Category','Products','Actions'],names.map(n=>tr([td(n,{fontWeight:600}),td(groups.get(n).length),td(btn('View',()=>this.setState({supplierCategoryView:n}),'primary'))],n)),{emptyMessage:'No categories yet. Use Add Category to choose what this supplier sells.'}),
      adding?h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'supplier-category-add-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();this.setState({supplierCategoryAdd:null});}},[h('header',{className:'po-dialog-header'},[h('h2',{id:'supplier-category-add-title'},'Add Category | '+(supplier?.name||'')),h('button',{className:'kita-button','aria-label':'Close add category',onClick:()=>this.setState({supplierCategoryAdd:null})},'Close')]),
        h('div',{className:'supplier-category-grid',style:{margin:'12px 0',maxHeight:260}},this.activeCategoryNames().filter(n=>!groups.has(n)).map(n=>h('label',{key:n,style:{display:'flex',gap:8,alignItems:'center',fontSize:13,border:'1px solid '+COLORS.border,borderRadius:8,padding:'8px 10px',background:'#fff',cursor:'pointer'}},[h('input',{type:'checkbox',checked:adding.includes(n),onChange:()=>this.setState({supplierCategoryAdd:adding.includes(n)?adding.filter(c=>c!==n):[...adding,n]})}),n]))),
        this.activeCategoryNames().every(n=>groups.has(n))?h('p',null,'All categories are already added.'):null,
        h('div',{style:{display:'flex',gap:8,justifyContent:'flex-end'}},[btn('Cancel',()=>this.setState({supplierCategoryAdd:null})),btn('Add',()=>{if(!adding.length){this.toast('Choose at least one category.','error');return;}this.saveSupplierCategories(supplier,[...(supplier?.categories||[]),...adding],'Categories added.');},'primary')])]):null,
      open?h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'supplier-category-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();this.setState({supplierCategoryView:null});}},[
        h('header',{className:'po-dialog-header'},[h('h2',{id:'supplier-category-title'},open+' | '+(supplier?.name||'')),h('button',{className:'kita-button','aria-label':'Close category products',onClick:()=>this.setState({supplierCategoryView:null})},'Close')]),
        table(['Product Name','Brand','Supplier Unit Cost (₱)'],rows.sort((a,b)=>String(a.product.name).localeCompare(String(b.product.name))).map(r=>tr([td(this.productLabel(r.product)),td((this.state.data?.BRANDS||[]).find(b=>String(b.id)===String(r.product.brandId))?.name||'—'),td(Number(r.link.costPrice)>0?peso(r.link.costPrice):'Not set')],r.product.id)),'No products in this category.'),
        explicit.has(open)&&!rows.length?h('div',{style:{display:'flex',justifyContent:'flex-end',padding:'12px 16px'}},[btn('Remove',async()=>{this.setState({supplierCategoryView:null});await this.removeSupplierCategory(supplier,open);},'danger')]):null
      ]):null
    ]);
  }
  saveSupplierCategories=async(supplier,categories,message)=>{
    try{await this.authPost('/api/suppliers/'+supplier.id,{...Object.fromEntries(['name','contact','phone','email','address','notes'].map(k=>[k,supplier[k]||''])),categories},'PATCH');await this.reloadCatalog();this.setState({supplierCategoryAdd:null});this.toast(message);}
    catch(e){this.toast(e.message,'error');}
  };
  removeSupplierCategory=async(supplier,name)=>{
    if(!await this.requestConfirmation('Remove '+name+' from '+supplier.name+'?',{title:'Remove Category',confirmLabel:'Remove'}))return;
    this.saveSupplierCategories(supplier,(supplier.categories||[]).filter(c=>c!==name),'Category removed.');
  };
  loadSupplierMovement=async(supplierId)=>{
    const m=this.state.supplierMove||{};const from=m.from||'',to=m.to||'',q=new URLSearchParams();if(from)q.set('from',from);if(to)q.set('to',to);
    this.setState({supplierMove:{...m,supplierId,loading:true,error:''}});
    try{const r=await this.sessionFetch('/api/suppliers/'+supplierId+'/stock-movement'+(q.toString()?'?'+q:''),{headers:{Accept:'application/json'},cache:'no-store'});const body=await r.json();if(!r.ok)throw Error(body.message||'Unable to load stock movement.');this.setState(s=>({supplierMove:{...s.supplierMove,supplierId,loading:false,data:body}}));}
    catch(e){this.setState(s=>({supplierMove:{...s.supplierMove,supplierId,loading:false,error:e.message}}));}
  };
  buildSupplierMovement(supplierId){
    const h=React.createElement,m=this.state.supplierMove||{};
    const products=new Map((this.state.data?.PRODUCTS||[]).map(p=>[Number(p.id),p]));
    const name=id=>{const p=products.get(Number(id));return p?this.productLabel(p):'Product #'+id;};
    const net=t=>Math.max(0,t.sold-t.voided-t.returned),rate=t=>t.received?Math.round(1000*net(t)/t.received)/10+'%':'—';
    const cols=[['Received',t=>t.received,'all'],['Sold (net)',net,'sold'],['Voided',t=>t.voided,'voided'],['Returned',t=>t.returned,'returned'],['Written off',t=>t.writtenOff,'written'],['On hand',t=>t.remaining,'onhand'],['Sold (%)',rate,'sold']];
    const total=m.supplierId===supplierId?m.data?.summary:null,count={all:'',sold:total?' ('+net(total)+')':'',voided:total?' ('+total.voided+')':'',returned:total?' ('+total.returned+')':'',written:total?' ('+total.writtenOff+')':'',onhand:total?' ('+total.remaining+')':''};
    const kinds=[['all','All'],['sold','Sold'],['voided','Voided'],['returned','Returned'],['written','Written off'],['onhand','On hand']],kind=m.kind||'all';
    const shown=cols.filter(c=>kind==='all'||c[2]==='all'||c[2]===kind),heads=shown.map(c=>c[0]);
    const cells=t=>shown.map(c=>td(c[1](t)));
    const keep=t=>kind==='all'||(kind==='sold'?net(t)>0:kind==='voided'?t.voided>0:kind==='returned'?t.returned>0:kind==='written'?t.writtenOff>0:t.remaining>0);
    const reasonHead=kind==='all'||kind==='written'?['Write-off Reasons']:[],reasonCell=r=>reasonHead.length?[td(r.reasons.join(', ')||'—')]:[];
    const data=m.supplierId===supplierId?m.data:null,detail=data&&m.detail!=null?data.orders.find(o=>String(o.poId??'none')===String(m.detail)):null;
    const set=patch=>this.setState(s=>({supplierMove:{...s.supplierMove,supplierId,...patch}}));
    const chip=(label,on,fn)=>h('button',{key:label,type:'button',className:'kita-button kita-button--'+(on?'primary':'ghost'),'data-action-tone':on?'blue':'outline','aria-pressed':on,onClick:fn},label);
    const range=(key,label)=>h('label',{key,style:{display:'flex',flexDirection:'column',gap:4,fontSize:12,fontWeight:700,color:COLORS.textSoft}},[label,h('input',{type:'date',value:m[key]||'',max:key==='from'?m.to||undefined:undefined,min:key==='to'?m.from||undefined:undefined,onChange:e=>{const v=e.target.value;this.setState(st=>({supplierMove:{...st.supplierMove,supplierId,[key]:v}}),()=>{const x=this.state.supplierMove;if(!x.from||!x.to||x.from<=x.to)this.loadSupplierMovement(supplierId);});},style:{height:38,width:170}})]);
    const filters=h('div',{style:{display:'flex',flexWrap:'wrap',alignItems:'flex-end',gap:12,marginBottom:12}},[range('from','From'),range('to','To'),
      (m.from||m.to)?h('button',{type:'button',className:'kita-button kita-button--ghost',style:{height:38},onClick:()=>{this.setState(st=>({supplierMove:{...st.supplierMove,from:'',to:''}}),()=>this.loadSupplierMovement(supplierId));}},'Clear'):null
    ]);
    if(m.supplierId===supplierId&&m.loading&&!data)return h('p',null,'Loading stock movement...');
    if(m.supplierId===supplierId&&m.error)return h('div',null,[filters,h('p',{role:'alert'},m.error)]);
    if(!data)return h('div',null,[filters,h('p',null,'Loading stock movement...')]);
    const s=data.summary;
    return h('section',{className:'supplier-performance'},[filters,
      h('div',{style:{display:'flex',flexWrap:'wrap',gap:8,margin:'0 0 12px'}},kinds.map(([k,l])=>chip(l+count[k],kind===k,()=>set({kind:k})))),
      this.recordTable('supplier-movement-orders-'+supplierId,['Order','First Received',...heads,'Actions'],data.orders.filter(o=>keep(o.totals)).map(o=>tr([td(o.poId||'No order'),td(String(o.firstReceived||'').slice(0,10)),...cells(o.totals),td(btn('View',()=>set({detail:o.poId??'none'}),'primary'))],o.poId||'none')),{emptyMessage:'No deliveries match this filter.'}),
      detail?h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'supplier-movement-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();set({detail:null});}},[
        h('header',{className:'po-dialog-header'},[h('h2',{id:'supplier-movement-title'},(detail.poId||'No order')+' | Stock movement'),h('button',{className:'kita-button','aria-label':'Close stock movement',onClick:()=>set({detail:null})},'Close')]),
        table(['Product Name',...heads,...reasonHead],[...detail.products.map(r=>tr([td(name(r.productId)),...cells(r.totals),...reasonCell(r)],r.productId)),tr([td('Total',{fontWeight:700}),...cells(detail.totals),...(reasonHead.length?[td('')]:[])],'total')])
      ]):null
    ]);
  }
  buildSupplierPerformance(supplierId,mode='performance'){
    const h=React.createElement,data=this.state.purchaseData;if(!data)return h('p',null,['Loading supplier performance...',btn('Refresh',()=>this.reloadPurchasing().catch(()=>{}))]);
    const orders=data.orders.filter(o=>String(o.supplierId)===String(supplierId)),ids=new Set(orders.map(o=>o.id));
    const allocations=(data.carryovers||[]).filter(a=>ids.has(a.sourcePo));
    const inspections=(data.inspections||[]).filter(i=>ids.has(i.poId));
    const lines=orders.flatMap(o=>o.lines),ordered=lines.reduce((n,l)=>n+Number(l.orderedQty)-Number(l.carryoverQty||0),0);
    const accepted=lines.reduce((n,l)=>{const carried=allocations.filter(a=>Number(a.targetLine)===Number(l.id)).reduce((v,a)=>v+Number(a.receivedQty),0);return n+Math.min(Number(l.orderedQty)-Number(l.carryoverQty||0),Math.max(0,Number(l.deliveredQty)-carried)+Number(l.resolvedQty||0));},0);
    const first=new Map();inspections.forEach(i=>{if(!first.has(i.orderLine))first.set(i.orderLine,i);});
    const missing=lines.reduce((n,l)=>n+Number(first.get(l.id)?.newMissing||0),0),damaged=inspections.reduce((n,i)=>n+Number(i.damaged),0);
    const history=orders.flatMap(o=>(o.receipts||[]).flatMap(r=>(r.lines||[]).map(l=>({o,r,l}))));
    const resolutions=(data.resolutions||[]).filter(r=>allocations.some(a=>a.id===r.carryoverId));
    const days=(a,r)=>{const source=orders.find(o=>o.id===a.sourcePo),start=source?.receipts?.map(x=>x.received_at||x.date).sort()[0];return start?Math.max(0,Math.floor((new Date(r.created_at)-new Date(start))/86400000)):null;};
    if(mode==='orders'){const values=new Map((this.state.purchaseOrdersLocal||[]).map(po=>[po.id,po]));
      return h('section',{className:'supplier-performance'},[h('div',{className:'receiving-card-metrics'},[kpi('Ordered Units',ordered),kpi('Accepted Units',accepted),kpi('Fulfillment Rate',ordered?(100*accepted/ordered).toFixed(1)+'%':'No orders'),kpi('Outstanding Units',Math.max(0,ordered-accepted))]),
        this.recordTable('supplier-orders-'+supplierId,['PO No.','Request Date','Status','Ordered (₱)','Undelivered (₱)','Actions'],orders.map(o=>{const v=values.get(o.id)||{};return tr([td(o.id),td(String(o.created||'').slice(0,10)),td(badge(o.status)),td(peso(v.orderedValue||0)),td(peso(v.outstandingValue||0)),td(btn('View',()=>this.setState({purchaseOrderDetail:o.id}),'primary'))],o.id);})),this.purchaseOrderDetails(),this.purchaseReviewDetails()]);}
    return h('section',{className:'supplier-performance'},[h('div',{className:'receiving-card-metrics'},[kpi('Initially Missing (recorded)',missing),kpi('Damaged (recorded)',damaged),kpi('Average Delivery Time',this.averageArrivalLabel(orders))]),
      h('h4',null,'Shortage Resolution History'),this.recordTable('supplier-resolutions-'+supplierId,['Original PO','Received Under PO','Quantity','Received Date','Days to Resolve'],resolutions.map(r=>{const a=allocations.find(a=>a.id===r.carryoverId);return tr([td(a.sourcePo),td(a.targetPo),td(r.quantity),td(String(r.created_at).slice(0,10)),td(days(a,r)??'Not recorded')],r.id);})),
      h('h4',null,'Outstanding Shortages'),this.recordTable('supplier-open-'+supplierId,['Original PO','Product Name','Outstanding','First Receipt'],orders.flatMap(o=>o.receipts?.length?o.lines.filter(l=>this.receivingOutstanding(l)>0).map(l=>tr([td(o.id),td(l.name),td(this.receivingOutstanding(l)),td(o.receipts.map(r=>r.date).sort()[0])],l.id)):[])),
      h('h4',null,'Delivery and Replacement History'),this.recordTable('supplier-deliveries-'+supplierId,['PO No.','Receiving No.','Received','Product Name','Accepted','Batch','Condition / replacement'],history.map(({o,r,l})=>tr([td(o.id),td(r.deliveryReference||r.id),td(r.date),td(l.name),td(l.deliveredQty),td(l.internalBatch||l.batchNumber||l.lotNumber||'Not recorded'),td([l.conditionText,l.followupNote].filter(Boolean).join(' · ')||'Not recorded')],l.id)))
    ]);
  }
  // Days from the PO date to each receipt, averaged and shown as whole days, e.g. 3.5 -> "3-4 days".
  averageArrivalLabel=orders=>{
    const day=v=>Date.parse(String(v||'').slice(0,10));
    const waits=orders.flatMap(o=>(o.receipts||[]).map(r=>Math.round((day(r.date||r.received_at)-day(o.created))/86400000))).filter(n=>n>=0);
    if(!waits.length)return 'No deliveries';
    const average=waits.reduce((a,b)=>a+b,0)/waits.length,low=Math.floor(average),high=Math.ceil(average);
    return low===high?low+(low===1?' day':' days'):low+'-'+high+' days';
  };
  buildReceivingAuditFilter(){
    const h=React.createElement;
    return h('label',{className:'receiving-audit-filter'},['Discrepancy Audit',h('select',{'aria-label':'Discrepancy audit',value:this.state.receivingAudit||'',onChange:e=>{this.setState({receivingAudit:e.target.value});this.setTableView('purchase-receiving',{page:1});}},[['','All discrepancies'],['missing','Missing items only'],['damaged','Damaged stock only'],['flagged','Discrepancy flagged'],['none','No discrepancy']].map(([value,label])=>h('option',{key:value,value},label)))]);
  }
  buildDeliveryHistory(orders){
    const h=React.createElement,groups=new Map();
    orders.forEach(o=>(o.receipts||[]).forEach(r=>{const key=r.deliveryBatch||r.id;if(!groups.has(key))groups.set(key,{batch:r.deliveryBatch||'Earlier receipt: '+r.id,date:r.date,recordedAt:r.received_at||r.date,entries:[]});const group=groups.get(key);if(String(r.received_at||r.date)>String(group.recordedAt))group.recordedAt=r.received_at||r.date;group.entries.push({order:o,receipt:r});}));
    if(!groups.size)return null;
    return h('details',{className:'delivery-history'},[h('summary',null,'Delivery Batch History'),this.recordTable('delivery-batches',['Batch','Received','Purchase Orders','Products Received'],[...groups.values()].sort((a,b)=>String(b.recordedAt).localeCompare(String(a.recordedAt))||String(b.batch).localeCompare(String(a.batch))).map(g=>tr([td(g.batch),td(g.date),td([...new Set(g.entries.map(e=>e.order.id))].join(', ')),td(h('details',null,[h('summary',null,g.entries.reduce((n,e)=>n+(e.receipt.lines||[]).length,0)+' items'),...g.entries.flatMap(e=>(e.receipt.lines||[]).map((l,i)=>h('p',{key:e.receipt.id+'-'+i},[h('strong',null,l.name+' · '+l.deliveredQty+' '+(l.unit||'units')),h('small',{style:{display:'block'}},e.order.id),l.followupNote?h('small',{style:{display:'block'}},l.followupNote):null])))]))],g.batch)))]);
  }
  buildReceivingExample(){
    const h=React.createElement;
    return h('details',{className:'receiving-example'},[
      h('summary',null,'Example: 35 received = 5 previously missing + 30 newly ordered'),
      h('div',{className:'receiving-example-content'},[
        h('p',null,'The same supplier delivers 35 units of one product: 5 missing from your original PO and 30 ordered on a new approved PO.'),
        h('div',{className:'receiving-example-split'},[
          h('div',null,[h('span',null,'Original PO'),h('strong',null,'5 units'),h('small',null,'Fulfill the previous shortage')]),
          h('div',null,[h('span',null,'New PO'),h('strong',null,'30 units'),h('small',null,'Receive the new order')])
        ]),
        h('ol',null,[
          h('li',null,'Open Receive delivery on the new PO and enter 30 delivered units.'),
          h('li',null,'Choose Add Outstanding Item, select the original PO and its product, then enter the 5 previously missing units.'),
          h('li',null,'Choose Review & Confirm, check both original PO allocations, then confirm the stock receipt once.')
        ]),
        h('p',{className:'receiving-example-result'},'Result: 35 units added to stock, one shared batch and Stock Receipt, separate product entries, and each quantity recorded against its own PO. The original PO keeps a follow-up note for the earlier shortage.'),
        h('p',{className:'receiving-example-note'},'Do not enter all 35 under the new PO. This is an example only; no stock is added by opening this guide.')
      ])
    ]);
  }
  newInspectionEntry=(order,line,type)=>({key:crypto.randomUUID(),poId:order?.id||'',version:Number(order?.receivingVersion||0),productId:Number(line?.productId||0),type,delivered:'',damaged:0,damageReason:'',disposition:'return',substituteProductId:null,substitutionReason:'',unitCost:line?.unitCost??0,lots:[{quantity:0,supplierLot:'',expiryDate:'',manufacturedDate:''}]});
  inspectionLine=entry=>this.state.purchaseData?.orders.find(o=>o.id===entry.poId)?.lines.find(l=>Number(l.productId)===Number(entry.productId));
  inspectionProduct=entry=>(this.state.productsLocal||this.state.data?.PRODUCTS||[]).find(p=>Number(p.id)===Number(entry.substituteProductId||entry.productId));
  inspectionValueLimit=entry=>{
    const l=this.inspectionLine(entry),o=this.state.purchaseData?.orders.find(o=>o.id===entry.poId);if(!l)return 0;
    const spent=(o?.receipts||[]).flatMap(r=>r.lines||[]).filter(r=>Number(r.originalProductId||r.productId)===Number(l.productId)).reduce((n,r)=>n+Math.round(Number(r.deliveredQty)*Number(r.unitCost)*100),0);
    return Math.max(0,Math.round(Number(l.orderedQty)*Number(l.unitCost)*100)-spent)/100;
  };
  inspectionAccepted=entry=>Math.max(0,Number(entry.delivered||0)-Number(entry.damaged||0));
  inspectionDue=entry=>{const l=this.inspectionLine(entry);if(!l)return 0;const b=l.obligation;return entry.type==='damaged'?Number(b?.damaged||0):entry.type==='missing'?Number(b?.missing??this.carryoverAvailable(l)):this.carryoverAvailable(l);};
  updateInspection=(key,changes)=>this.setState(s=>({inspectionReview:false,inspectionErrors:{},inspection:{...s.inspection,entries:s.inspection.entries.map(e=>{if(e.key!==key)return e;const next={...e,...changes};if(('delivered' in changes||'damaged' in changes)&&next.lots.length===1)next.lots=[{...next.lots[0],quantity:this.inspectionAccepted(next)}];return next;})},receiveError:''}));
  updateInspectionLot=(entry,index,changes)=>this.updateInspection(entry.key,{lots:entry.lots.map((l,i)=>i===index?{...l,...changes}:l)});
  inspectionPayload=()=>{const d=this.state.inspection;return {...d,automaticLots:true,supplierReference:undefined,entries:d.entries.map(({key,...e})=>({...e,delivered:Number(e.delivered||0),damaged:Number(e.damaged||0),unitCost:Number(e.unitCost),lots:this.inspectionAccepted(e)>0?e.lots.map(l=>({...l,quantity:Number(l.quantity),expiryDate:l.expiryDate||null,manufacturedDate:null,supplierLot:null})):[]}))};};
  receivingFieldError=key=>this.state.inspectionErrors?.[key]?React.createElement('small',{className:'receiving-field-error',role:'alert'},this.state.inspectionErrors[key]):null;
  reviewInspection=()=>{
    const d=this.state.inspection,entered=d.entries,errors={},today=this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10);
    const add=(key,message)=>{if(!errors[key])errors[key]=message;};
    if(!d.deliveryDate)add('deliveryDate','Select a delivery date.');
    else if(d.deliveryDate>today)add('deliveryDate','Delivery date cannot be in the future.');
    entered.forEach((e,i)=>{
      const key='entries.'+i+'.',name=this.inspectionProduct(e)?.name||this.inspectionLine(e)?.name||'selected product';
      if(!e.poId||!e.productId)add(key+'productId','Select the original purchase order and product.');
      for(const [field,label] of [['delivered','delivered quantity'],['damaged','damaged quantity']]){
        if(field==='damaged'&&(e[field]==null||String(e[field]).trim()===''))continue;
        if(e[field]==null||String(e[field]).trim()==='')add(key+field,'Enter the '+label+' for '+name+'. Enter 0 when none.');
        else if(!Number.isInteger(Number(e[field]))||Number(e[field])<0||Number(e[field])>1000000)add(key+field,'Enter a whole '+label+' between 0 and 1,000,000 for '+name+'.');
      }
      if(Number(e.damaged)>Number(e.delivered))add(key+'damaged','Damaged quantity cannot exceed delivered quantity for '+name+'.');
      if(Number(e.delivered)>this.inspectionDue(e))add(key+'delivered','Delivered quantity exceeds the outstanding quantity for '+name+'.');
      if(Number(e.damaged)>0&&!String(e.damageReason||'').trim())add(key+'damageReason','Enter a damage reason for '+name+'.');
      if(Number(e.damaged)>0&&!e.disposition)add(key+'disposition','Select a damage disposition for '+name+'.');
      if(e.unitCost==null||String(e.unitCost).trim()===''||!this.validAmount(e.unitCost))add(key+'unitCost','Enter a valid purchase cost for '+name+'.');
      const groupValue=entered.filter(x=>x.poId===e.poId&&Number(x.productId)===Number(e.productId)).reduce((n,x)=>n+Math.round(this.inspectionAccepted(x)*Number(x.unitCost)*100),0);
      if(groupValue>Math.round(this.inspectionValueLimit(e)*100))add(key+'unitCost','Receiving value for '+name+' exceeds the remaining approved value of '+peso(this.inspectionValueLimit(e))+'.');
      if(e.substituteProductId&&!String(e.substitutionReason||'').trim())add(key+'substitutionReason','Enter a replacement reason for '+name+'.');
      if(this.inspectionAccepted(e)>0){
        const lot=e.lots[0]||{},perishable=this.state.data?.CATEGORIES?.find(c=>c.name===this.inspectionProduct(e)?.category)?.classification==='Perishable';
        if(!lot.expiryDate&&(perishable||!lot.noExpiry))add(key+'lots.0.expiryDate','Enter the expiration date for '+name+'.');
        else if(lot.expiryDate&&lot.expiryDate<=today)add(key+'lots.0.expiryDate','Expiration date must be after today for '+name+'.');
      }
      if(e.type!=='current'&&Number(e.delivered)<=0)add(key+'delivered','Enter a delivered quantity for '+name+', or remove this entry.');
    });
    if(!entered.some(e=>Number(e.delivered)>0)&&!Object.keys(errors).length)add('entries','Enter a delivered quantity for at least one product.');
    const first=Object.keys(errors)[0];
    this.setState({inspectionErrors:errors,receiveError:first?errors[first]:'',inspectionReview:!first},()=>{if(first)setTimeout(()=>{const field=document.querySelector('[data-receiving-field="'+first+'"]');field?.focus();field?.scrollIntoView({block:'center',behavior:'smooth'});},0);});
    return !first;
  };
  submitInspection=async()=>{
    if(this.receivingBusy||!this.state.inspectionReview)return;
    if(!this.reviewInspection())return;
    if(!await this.requestConfirmation('Submit this stock receipt inspection? Items with issues will wait for Admin review.',{title:'Submit Stock Receipt',confirmLabel:'Submit'}))return;
    if(this.receivingBusy)return;
    this.receivingBusy=true;this.setState({receivingSaving:true,receiveError:''});
    try{
      const result=await this.authPost('/api/stock-receipts',this.inspectionPayload());
      this.setState({purchaseReceivingId:null,inspection:null,inspectionReview:false,lastReceivedPo:null,lastStockReceipt:result.id,receivingTab:'history',receivingSuccess:{id:result.id,status:result.status,message:result.message},receivingRefreshError:''});
      this.toast(result.message);
      const refresh=await Promise.allSettled([this.reloadPurchasing(),this.reloadCatalog()]);
      if(refresh.some(r=>r.status==='rejected'))this.setState({receivingRefreshError:'Receipt saved. Refresh to load the latest receiving and inventory records.'});
    }
    catch(error){const errors=Object.fromEntries(Object.entries(error.body?.errors||{}).map(([key,value])=>[key,value[0]]));this.setState({receiveError:error.message,inspectionErrors:errors,inspectionReview:false});}finally{this.receivingBusy=false;this.setState({receivingSaving:false});}
  };
  stockReceiptAction=async(record,action)=>{
    if(this.receivingBusy)return;
    const note=this.state.stockReceiptReviewNotes?.[record.id]||'';
    if(action!=='post'&&!note.trim()){markFields([['receiptNote-'+record.id,'Review note is required.']]);this.toast('Enter a review note.','error');return;}
    if(action==='post'&&!await this.requestConfirmation('Post accepted inventory for '+record.id+'?'))return;
    if(action!=='post'){const label=String(action).toLowerCase().startsWith('rej')||String(action).toLowerCase().startsWith('dec')?'Reject':'Approve';if(!await this.requestConfirmation(label+' stock receipt '+record.id+'?',{title:label+' Stock Receipt',confirmLabel:label,danger:label==='Reject'}))return;}
    this.receivingBusy=true;this.setState({receivingSaving:true});
    try{const result=await this.authPost('/api/stock-receipts/'+encodeURIComponent(record.id)+(action==='post'?'/post':'/review'),action==='post'?{}:{action,note},action==='post'?'POST':'PATCH');this.toast(result.message);await Promise.all([this.reloadPurchasing(),this.reloadCatalog()]);}
    catch(error){this.toast(error.message,'error');}finally{this.receivingBusy=false;this.setState({receivingSaving:false});}
  };
  buildStockReceiptHistory(review=false){
    const h=React.createElement,s=this.state,records=(s.purchaseData?.stockReceipts||[]).filter(r=>!review||r.status==='Pending Approval').slice().sort((a,b)=>String(b.posted_at||b.created_at||b.deliveryDate||'').localeCompare(String(a.posted_at||a.created_at||a.deliveryDate||''))||String(b.id).localeCompare(String(a.id)));
    if(!records.length)return null;
    const selected=records.find(r=>r.id===s.receiptHistoryId&&s.receiptHistoryReview===review);
    const close=()=>{if(!this.receivingBusy)this.setState({receiptHistoryId:null});};
    const status=r=>h('span',{className:'receipt-history-status'},r.status);
    return h('section',{className:'stock-receipt-history'},[
      h('div',{className:'receipt-history-heading'},[h('h3',null,review?'Stock receipts awaiting approval':'Stock receipts'),h('span',null,countLabel(records.length,'receipt'))]),
      h('div',{className:'receipt-history-list'},records.map(r=>{
        const lines=r.summary||[],names=[...new Set(lines.map(e=>e.name).filter(Boolean))],pos=[...new Set(lines.map(e=>e.poId).filter(Boolean))];
        return h('article',{key:r.id,className:'receipt-history-card'},[
          h('div',{className:'receipt-history-info'},[h('div',{className:'receipt-history-title'},[h('strong',null,r.id),status(r)]),
            h('p',null,[r.deliveryDate||'Date not recorded',' · '+pos.join(', '),(r.receipts||[]).length?' · Receiving No. '+r.receipts.map(x=>x.receiptId).join(', '):'']),h('p',{className:'receipt-history-products'},names.slice(0,3).join(', ')+(names.length>3?' +'+(names.length-3)+' more':''))]),
          h('button',{type:'button',className:'kita-button kita-button--primary','aria-haspopup':'dialog','aria-label':'View details for '+r.id,onClick:()=>this.setState({receiptHistoryId:r.id,receiptHistoryReview:review})},'View Details')
        ]);
      })),
      selected?h('dialog',{className:'receipt-history-dialog','aria-label':'Stock receipt '+selected.id,ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
        h('header',{className:'receipt-history-dialog-header'},[h('div',null,[h('span',{className:'receipt-history-eyebrow'},'STOCK RECEIPT'),h('h2',null,selected.id),h('p',null,'Recorded on '+(selected.deliveryDate||'Not recorded'))]),h('button',{type:'button',className:'receipt-history-close','aria-label':'Close receipt details',disabled:!!s.receivingSaving,onClick:close},'×')]),
        h('div',{className:'receipt-history-dialog-body',tabIndex:0,'aria-label':'Receipt items, scroll for more'},[
          h('div',{className:'receipt-history-audit'},[status(selected),h('span',null,(selected.exceptions||[]).join('; ')||'No exceptions')]),
          selected.payload?.supplierReference&&!isGeneratedReference(selected.payload.supplierReference)?h('p',null,'Supplier Reference: '+selected.payload.supplierReference):null,
          h('div',{className:'inspection-table-wrap'},table(['Original PO','Product Name','Type','Delivered','Damaged','Accepted','Outstanding'],(selected.summary||[]).map((e,i)=>tr([td(e.poId),td(e.name),td({current:'Current order',missing:'Missing items',damaged:'Replacement',outstanding:'Outstanding items'}[e.type]||e.type),td(e.delivered),td(e.damaged),td(e.accepted),td(e.remaining)],i)))),
          review?h('div',{className:'inspection-approval'},[h('label',null,['Review Note *',h('textarea',{'data-field':'receiptNote-'+selected.id,value:s.stockReceiptReviewNotes?.[selected.id]||'',disabled:!!s.receivingSaving,onChange:e=>this.setState(s=>({stockReceiptReviewNotes:{...s.stockReceiptReviewNotes,[selected.id]:e.target.value}}))})]),...['Approved','Declined'].map(action=>h('button',{type:'button',className:'kita-button',disabled:!!s.receivingSaving,onClick:()=>this.stockReceiptAction(selected,action)},action==='Approved'?'Approve receipt':'Reject receipt'))]):null
        ]),
        h('footer',{className:'receipt-history-dialog-footer'},[h('button',{type:'button',className:'kita-button',autoFocus:true,disabled:!!s.receivingSaving,onClick:close},'Close'),h('div',{className:'receipt-history-footer-actions'},[!review&&selected.status==='Approved'?h('button',{type:'button',className:'kita-button',disabled:!!s.receivingSaving,onClick:()=>this.stockReceiptAction(selected,'post')},'Post Approved Receipt'):null,h('a',{className:'kita-button kita-button--primary',href:'/stock-receipts/'+encodeURIComponent(selected.id)+'/report',target:'_blank',rel:'noopener'},'View / Print stock receipt')])])
      ]):null
    ]);
  }
  buildInspectionPopup(order,close){
    const h=React.createElement,d=this.state.inspection;if(!d)return null;
    const primary=d.entries.filter(e=>e.type==='current'),extra=d.entries.filter(e=>e.type!=='current');
    const sourceOrders=this.state.purchaseData.orders.filter(o=>o.id!==order.id&&String(o.supplierId)===String(order.supplierId)&&o.receipts?.length&&o.created<=order.created&&!['Cancelled','Closed','Fully Received'].includes(o.status)&&o.lines.some(l=>this.carryoverAvailable(l)>0));
    const accepted=d.entries.reduce((n,e)=>n+this.inspectionAccepted(e),0),units=[...new Set(d.entries.filter(e=>this.inspectionAccepted(e)>0).map(e=>this.purchaseUnit(this.inspectionLine(e)||{})))];
    const quantityLabel=units.length===1?units[0]:units.length?'units (mixed units)':'units';
    const field=(label,value,onChange,props={})=>h('label',null,[label,h('input',{required:!props.readOnly,value:value??'',onChange,...props})]);
    const edit=(e,k,type='number')=>{const key='entries.'+d.entries.indexOf(e)+'.'+k;return h('div',null,[h('input',{required:k!=='damaged',placeholder:k==='damaged'?'0':undefined,'data-receiving-field':key,'aria-invalid':!!this.state.inspectionErrors?.[key],'aria-label':k+' for '+e.poId+' '+e.productId,type,min:0,step:1,value:e[k],onChange:ev=>this.updateInspection(e.key,{[k]:ev.target.value})}),this.receivingFieldError(key)]);};
    const details=e=>{
      const l=this.inspectionLine(e),product=this.inspectionProduct(e),accepted=this.inspectionAccepted(e);if(!l)return null;
      const candidates=(this.state.productsLocal||this.state.data?.PRODUCTS||[]).filter(p=>p.status==='Active'&&!p.archivedAt&&Number(p.id)!==Number(e.productId)&&String(p.stockUnit||p.unit).toLowerCase()===String(l.unit).toLowerCase());
      return h('div',{className:'inspection-entry-details'},[
        h('p',{className:'inventory-help'},'Outstanding value limit: '+peso(this.inspectionValueLimit(e))+' | Receiving value: '+peso(accepted*Number(e.unitCost))),
        Number(e.damaged)>0?h('div',{className:'inspection-damage'},[h('strong',null,'Damaged goods — excluded from saleable stock'),h('div',null,[field('Damage reason *',e.damageReason,ev=>this.updateInspection(e.key,{damageReason:ev.target.value}),{maxLength:500,'data-receiving-field':'entries.'+d.entries.indexOf(e)+'.damageReason'}),this.receivingFieldError('entries.'+d.entries.indexOf(e)+'.damageReason')]),h('label',null,['Disposition',h('select',{'data-receiving-field':'entries.'+d.entries.indexOf(e)+'.disposition',value:e.disposition,onChange:ev=>this.updateInspection(e.key,{disposition:ev.target.value})},[['return','Return to supplier'],['reject','Reject at delivery'],['quarantine','Quarantine (not saleable)']].map(([v,t])=>h('option',{value:v,key:v},t)))]),h('small',null,'Damaged quantities remain outstanding until replaced or resolved through an approved adjustment.')]):null,
        (e.type!=='current'||Number(l.deliveredQty)>0||Number(l.obligation?.damaged)>0)?h('details',{className:'inspection-options',open:true},[h('summary',null,'Same Product or Replacement'),h('label',null,['Product Received',h('select',{'aria-label':'Replacement product for '+e.poId+' '+e.productId,value:e.substituteProductId||'',onChange:ev=>{const p=candidates.find(p=>String(p.id)===ev.target.value);this.updateInspection(e.key,{substituteProductId:p?Number(p.id):null,unitCost:p?p.unitPrice:l.unitCost});}},[h('option',{value:''},'Original product — '+l.name),...candidates.map(p=>h('option',{key:p.id,value:p.id},p.name+' · '+peso(p.unitPrice)))])]),e.substituteProductId?h('div',null,[field('Substitution reason *',e.substitutionReason,ev=>this.updateInspection(e.key,{substitutionReason:ev.target.value}),{maxLength:500,'data-receiving-field':'entries.'+d.entries.indexOf(e)+'.substitutionReason'}),this.receivingFieldError('entries.'+d.entries.indexOf(e)+'.substitutionReason')]):null,null]):null,
        h('details',{className:'inspection-options',open:true},[h('summary',null,'Purchase cost: '+peso(e.unitCost)),h('div',null,[field('Actual unit cost',e.unitCost,ev=>this.updateInspection(e.key,{unitCost:ev.target.value}),{type:'number',min:0,step:'0.01','data-receiving-field':'entries.'+d.entries.indexOf(e)+'.unitCost'}),this.receivingFieldError('entries.'+d.entries.indexOf(e)+'.unitCost')]),null]),
        accepted>0?h('p',{className:'inventory-help'},'Lot number and quantity are assigned automatically. Record a separate receipt for a different expiration date.'):null

      ]);
    };
    const row=e=>{const l=this.inspectionLine(e),p=this.inspectionProduct(e),due=this.inspectionDue(e);return h(React.Fragment,{key:e.key},[
      h('tr',null,[td(l?.name||''),td(p?.sku||p?.barcode||p?.id||''),td(l?.unit||''),td(l?.orderedQty||0),td(due),td(edit(e,'delivered')),td(edit(e,'damaged')),td(h('output',null,this.inspectionAccepted(e))),td(h('output',null,Math.max(0,due-Number(e.delivered||0)))),td(h('div',{className:'receiving-expiration'},[h('input',{'aria-label':'Expiration for '+e.poId+' '+e.productId,'data-receiving-field':'entries.'+d.entries.indexOf(e)+'.lots.0.expiryDate','aria-invalid':!!this.state.inspectionErrors?.['entries.'+d.entries.indexOf(e)+'.lots.0.expiryDate'],type:'date',required:this.inspectionAccepted(e)>0&&!e.lots[0]?.noExpiry,disabled:!!e.lots[0]?.noExpiry||this.inspectionAccepted(e)===0,value:e.lots[0]?.expiryDate||'',onChange:ev=>this.updateInspectionLot(e,0,{expiryDate:ev.target.value})}),this.state.data?.CATEGORIES?.find(c=>c.name===p?.category)?.classification!=='Perishable'&&this.inspectionAccepted(e)>0?h('label',null,[h('input',{type:'checkbox',checked:!!e.lots[0]?.noExpiry,onChange:ev=>this.updateInspectionLot(e,0,{noExpiry:ev.target.checked,expiryDate:''})}),'No expiration date']):null,this.receivingFieldError('entries.'+d.entries.indexOf(e)+'.lots.0.expiryDate')]))]),
      h('tr',{className:'inspection-detail-row'},[h('td',{colSpan:10},details(e))])
    ]);};
    return h('dialog',{className:'receiving-dialog inspection-dialog','aria-label':'Receive delivery inspection',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:ev=>{ev.preventDefault();close();}},h('div',{className:'inspection-shell'},[
      h('header',{className:'inspection-header'},[h('div',null,[h('small',null,'STOCK RECEIVING'),h('h2',null,'Receive Delivery'),null]),h('button',{type:'button','aria-label':'Close receiving',disabled:!!this.state.receivingSaving,onClick:close},'×')]),
      h('div',{className:'inspection-scroll'},h('fieldset',{className:'inspection-body',disabled:!!this.state.receivingSaving},[
        h('div',{className:'inspection-po-details'},[field('PO No.',order.id,null,{readOnly:true}),field('Supplier',order.supplierName||this.purchaseSupplier(order.supplierId),null,{readOnly:true}),field('PO Date',String(order.created||'').slice(0,10),null,{readOnly:true}),h('div',null,[h('small',null,'PO Status'),badge(order.status)])]),
        this.state.inspectionReview?h('section',{className:'inspection-review'},[h('h3',null,'Review Stock Receipt'),null,h('div',{className:'inspection-table-wrap'},table(['PO No.','Product Name','Receiving type','Received Item','Damaged','Accepted','Remaining'],d.entries.filter(e=>Number(e.delivered)>0).map(e=>tr([td(e.poId),td(this.inspectionProduct(e)?.name),td(e.type==='current'?'Current PO':e.type==='damaged'?'Damaged replacement':e.type==='missing'?'Previously missing':'Previous outstanding'),td(e.delivered),td(e.damaged||0),td(this.inspectionAccepted(e)),td(Math.max(0,this.carryoverAvailable(this.inspectionLine(e)||{})-this.inspectionAccepted(e)))],e.key)))),...d.entries.filter(e=>Number(e.delivered)>0).map(e=>h('p',{key:e.key},[h('strong',null,(this.inspectionProduct(e)?.name||'')+' — '+e.poId),': '+e.lots.map(l=>countLabel(l.quantity,'unit')+' / lot '+(l.supplierLot||'assigned automatically')+' / expiry '+(l.expiryDate||'not applicable')).join('; ')]))]):h(React.Fragment,null,[
          h('details',{className:'inspection-delivery-info',open:true},[h('summary',null,'Delivery information · '+d.deliveryDate),h('div',{className:'inspection-delivery-grid'},[h('div',null,[field('Delivery Date',d.deliveryDate,ev=>this.setState({inspection:{...d,deliveryDate:ev.target.value}}),{type:'date',max:this.state.data?.BUSINESS_DATE,'data-receiving-field':'deliveryDate','aria-invalid':!!this.state.inspectionErrors?.deliveryDate}),this.receivingFieldError('deliveryDate')]),field('Receiving No.','Assigned automatically when saved',null,{readOnly:true}),field('Received By',this.state.authenticatedUser?.name||'',null,{readOnly:true})])]),
          h('section',null,[h('div',{className:'inspection-section-title'},[h('h3',null,'1. Products for this Purchase Order'),h('span',null,countLabel(primary.length,'product'))]),null,stickyTable(h('div',{className:'inspection-table-wrap'},h('table',null,[h('thead',null,h('tr',null,['Product Name','Barcode / Code','Unit','Ordered','Outstanding','Received Item','Damaged','Accepted','Undelivered','Expiration'].map(t=>h('th',{key:t},t)))),h('tbody',null,primary.map(row))])))]),
          h('section',{className:'inspection-additional'},[h('div',{className:'inspection-section-title'},[h('div',null,[h('h3',null,'2. Add Outstanding Item (Optional)'),null]),h('button',{type:'button',className:'inspection-add-button',disabled:!sourceOrders.length,onClick:()=>this.setState({inspection:{...d,entries:[...d.entries,this.newInspectionEntry(null,null,'outstanding')]}})},'+ Add Outstanding Item')]),!sourceOrders.length?h('small',null,'No other eligible previous POs for this supplier.'):null,...extra.map(e=>{
            const source=sourceOrders.find(o=>o.id===e.poId),l=this.inspectionLine(e),b=l?.obligation;
            return h('div',{className:'inspection-previous-card',key:e.key},[h('div',{className:'inspection-section-title'},[h('strong',null,'Previous Purchase Order Item'),h('button',{type:'button',className:'inspection-text-button',onClick:()=>this.setState({inspection:{...d,entries:d.entries.filter(x=>x.key!==e.key)}})},'Remove')]),
              h('div',{className:'inspection-previous-selects'},[
                h('label',null,['Original PO No.',h('select',{'aria-label':'Original PO '+e.key,value:e.poId,onChange:ev=>{const o=sourceOrders.find(o=>o.id===ev.target.value);this.updateInspection(e.key,{...this.newInspectionEntry(o,null,'outstanding'),key:e.key});}},[h('option',{value:''},'Select previous PO'),...sourceOrders.map(o=>h('option',{value:o.id,key:o.id},o.id))])]),
                h('label',null,['Original Product',h('select',{'aria-label':'Outstanding product '+e.key,value:e.productId||'',onChange:ev=>{const l=source?.lines.find(l=>Number(l.productId)===Number(ev.target.value));this.updateInspection(e.key,{...this.newInspectionEntry(source,l,(!l?.obligation||l.obligation.unclassified)?'outstanding':l?.obligation?.missing>0?'missing':'damaged'),key:e.key});}},[h('option',{value:''},'Select product'),...(source?.lines||[]).filter(l=>this.carryoverAvailable(l)>0).map(l=>h('option',{value:l.productId,key:l.productId},l.name+' · '+this.carryoverAvailable(l)+' outstanding'))])]),
                h('label',null,['Receiving Type',h('select',{'aria-label':'Receiving type '+e.key,value:e.type,onChange:ev=>this.updateInspection(e.key,{type:ev.target.value,delivered:'',damaged:'',lots:[{quantity:0,supplierLot:'',expiryDate:'',manufacturedDate:''}]})},b?.unclassified||!b||!l?[h('option',{value:'outstanding'},'Previous outstanding item')]:[...(Number(b?.missing??this.carryoverAvailable(l))>0?[h('option',{value:'missing'},'Previously missing item')]:[]),...(Number(b?.damaged)>0?[h('option',{value:'damaged'},'Damaged replacement')]:[])])])
              ]),b?.unclassified?null:null,
              l?stickyTable(h('div',{className:'inspection-table-wrap'},h('table',null,[h('thead',null,h('tr',null,['Product Name','Barcode / Code','Unit','Ordered','Outstanding','Received Item','Damaged','Accepted','Undelivered','Expiration'].map(t=>h('th',{key:t},t)))),h('tbody',null,row(e))]))):null
            ]);
          })]),
          h('section',null,[h('h3',null,'3. Receiving Notes (optional)'),h('textarea',{'aria-label':'Receiving notes','data-receiving-field':'notes','aria-invalid':!!this.state.inspectionErrors?.notes,rows:2,maxLength:2000,required:false,placeholder:'Optional: add receiving remarks or delivery details.',value:d.notes,onChange:ev=>this.setState({inspection:{...d,notes:ev.target.value}})}),this.receivingFieldError('notes')])
        ]),
        this.state.receiveError?h('p',{role:'alert',className:'inspection-error'},this.state.receiveError):null
      ])),
      h('footer',{className:'inspection-footer'},[h('div',{className:'inspection-totals'},[h('div',null,[h('small',null,'Current PO accepted'),h('strong',null,countLabel(primary.reduce((n,e)=>n+this.inspectionAccepted(e),0),'unit'))]),h('div',null,[h('small',null,'Previous PO accepted'),h('strong',null,countLabel(extra.reduce((n,e)=>n+this.inspectionAccepted(e),0),'unit'))]),h('div',null,[h('small',null,'Total accepted'),h('strong',null,accepted+' '+quantityLabel)])]),h('div',{className:'inspection-footer-actions'},[h('button',{type:'button',className:'receive-cancel',disabled:!!this.state.receivingSaving,onClick:this.state.inspectionReview?()=>this.setState({inspectionReview:false}):close},this.state.inspectionReview?'Edit Receipt':'Cancel'),h('button',{type:'button',className:'primary-button',disabled:!!this.state.receivingSaving,onClick:this.state.inspectionReview?this.submitInspection:this.reviewInspection},this.state.receivingSaving?'Saving...':this.state.inspectionReview?'Confirm Stock Receipt':'Review & Confirm')])])
    ]));
  }

  receivingQuantityLabel(lines,quantity){
    const totals=new Map();
    lines.forEach(l=>{const unit=this.purchaseUnit(l)||'units';totals.set(unit,(totals.get(unit)||0)+Number(quantity(l)||0));});
    return [...totals].map(([unit,n])=>n+' '+unit).join(' · ')||'0 units';
  }
  receivingActivity=order=>String(order.received_at||(order.receipts||[]).map(r=>r.received_at||r.date||'').sort().at(-1)||order.request?.approved_at||order.created||'');
  receivingPriceInput=(product,id,disabled=false)=>React.createElement('input',{type:'number',min:'0.01',step:'0.01',id:'barcode-popup-price','data-field':'price-'+id,'aria-label':'Selling price for '+(product?.name||id),placeholder:'Required',value:this.state.receivingPriceDrafts?.[id]??(Number(product?.price)>0?product.price:''),disabled,onChange:e=>this.setState(s=>({receivingPriceDrafts:{...(s.receivingPriceDrafts||{}),[id]:e.target.value}}))});
  openBarcodePopup=(productId,receiptId)=>this.setState(s=>({barcodePopup:{productId,receiptId,error:''},receivingBarcodeDrafts:{...(s.receivingBarcodeDrafts||{}),[productId]:''}}));
  closeBarcodePopup=()=>{if(!this.barcodeSaving)this.setState({barcodePopup:null});};
  // Every received unit carries its own barcode: units received on a receipt, and the ones already registered.
  unitProgress=(productId,receiptId)=>{
    const receipt=(this.state.data?.RECEIVING_RECORDS||[]).find(r=>String(r.id)===String(receiptId));
    const expected=(receipt?.lines||[]).filter(l=>Number(l.productId)===Number(productId)).reduce((sum,l)=>sum+Number(l.deliveredQty||0),0);
    const codes=(this.state.data?.UNIT_BARCODES||[]).filter(u=>Number(u.productId)===Number(productId)&&String(u.receiptId)===String(receiptId));
    return {expected,registered:codes.length,codes:codes.map(u=>u.barcode)};
  };
  buildBarcodePopup(){
    const h=React.createElement,popup=this.state.barcodePopup,products=this.state.productsLocal||this.state.data?.PRODUCTS||[];
    const product=products.find(p=>Number(p.id)===Number(popup.productId));if(!product)return null;
    const progress=this.unitProgress(product.id,popup.receiptId),done=progress.registered>=progress.expected&&progress.expected>0;
    const barcode=String(this.state.receivingBarcodeDrafts?.[product.id]||''),save=()=>this.assignReceivedBarcode(product.id,popup.receiptId,true);
    return h('div',{key:'barcode-popup',style:{position:'fixed',inset:0,background:'rgba(15,31,74,0.38)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50,padding:16},onKeyDown:e=>{if(e.key==='Escape')this.closeBarcodePopup();}},
      h('div',{role:'dialog','aria-modal':true,'aria-labelledby':'barcode-popup-title',className:'category-dialog',style:{width:460,maxWidth:'100%',maxHeight:'90vh',overflowY:'auto',background:'#fff',padding:24}},[
        h('h2',{key:'t',id:'barcode-popup-title',className:'panel-title'},'Register Barcode'),
        h('dl',{key:'d',className:'receiving-transaction-details'},[['Item',this.productLabel(product)],['Product ID',product.id],['Receiving No.',popup.receiptId],['Registered',progress.registered+' of '+progress.expected+' units']].map(([label,value])=>h('div',{key:label},[h('dt',null,label),h('dd',null,String(value))]))),
        h('p',{key:'h',className:'inventory-help'},'Each unit has its own barcode. Scan or type the barcode of one unit, then press Enter — repeat for every unit.'),
        done?null:h('div',{key:'b',className:'field-group'},[h('label',{htmlFor:'barcode-popup-input'},'Barcode of unit '+(progress.registered+1)+' of '+progress.expected+' *'),h('input',{id:'barcode-popup-input','data-field':'barcode-'+product.id,autoFocus:true,autoComplete:'off',placeholder:'Scan or type the unit barcode',value:barcode,onChange:e=>this.setState(s=>({receivingBarcodeDrafts:{...(s.receivingBarcodeDrafts||{}),[product.id]:e.target.value},barcodePopup:{...s.barcodePopup,error:''}})),onKeyDown:e=>{if(e.key==='Enter'){e.preventDefault();save();}}})]),
        done||progress.registered>0?null:h('div',{key:'p',className:'field-group'},[h('label',{htmlFor:'barcode-popup-price'},'Selling Price (₱) *'),this.receivingPriceInput(product,product.id)]),
        progress.codes.length?h('p',{key:'c',className:'inventory-help'},'Registered: '+progress.codes.slice(-5).join(', ')+(progress.codes.length>5?' … (+'+(progress.codes.length-5)+' earlier)':'')):null,
        popup.error?h('div',{key:'e',role:'alert',className:'alert'},popup.error):null,
        h('div',{key:'a',className:'dialog-actions'},[btn(done?'Close':'Cancel',this.closeBarcodePopup),done?null:btn('Register Unit',save,'primary')]),
      ]));
  }
  assignReceivedBarcode=async(productId,receiptId,fromPopup=true)=>{
    const barcode=String(this.state.receivingBarcodeDrafts?.[productId]||'').trim();
    const fail=message=>this.setState(s=>({barcodePopup:s.barcodePopup?{...s.barcodePopup,error:message}:null}));
    markFields([['barcode-'+productId,barcode?'':'Barcode is required.']]);
    if(!barcode){fail('Enter the barcode before registering it.');return;}
    const progress=this.unitProgress(productId,receiptId);
    const lower=barcode.toLowerCase(),taken=(this.state.data?.UNIT_BARCODES||[]).some(u=>String(u.barcode).toLowerCase()===lower)||(this.state.productsLocal||this.state.data?.PRODUCTS||[]).some(p=>String(p.barcode||'').trim().toLowerCase()===lower);
    if(taken){fail('This barcode is already used by another unit. Every unit needs its own unique barcode.');return;}
    if(this.barcodeSaving)return;
    const product=(this.state.productsLocal||this.state.data?.PRODUCTS||[]).find(p=>Number(p.id)===Number(productId));
    const price=this.state.receivingPriceDrafts?.[productId]??product?.price;
    const hasPrice=String(price??'').trim()!==''&&Number(price)!==0;
    if(progress.registered===0&&(!hasPrice||!this.validAmount(price)||Number(price)<=0)){fail('Enter the selling price for this delivery before registering the first unit.');return;}
    this.barcodeSaving=true;
    this.authPost('/api/products/'+productId+'/unit-barcodes',{barcode,receiptId,...(hasPrice&&progress.registered===0?{price:Number(price)}:{})}).then(result=>this.reloadCatalog().then(()=>this.setState(s=>({barcodePopup:result.complete?null:s.barcodePopup,receivingBarcodeDrafts:{...(s.receivingBarcodeDrafts||{}),[productId]:''}}))).then(()=>{if(result.complete)this.toast('All '+result.expected+' units registered. The item is now available at checkout.');})).catch(error=>fail(error.message)).finally(()=>{this.barcodeSaving=false;});
  };
  deliveryOverdue(order){
    const expected=String(order.expectedDeliveryDate||'').slice(0,10),today=this.state.data?.BUSINESS_DATE;
    return !!expected&&!!today&&expected<today;
  }
  saveFollowUp=async order=>{
    const f=this.state.followUp?.id===order.id?this.state.followUp:{};
    if(!this.checkFields([['followUpVia',f.via?'':'Select how you followed up.'],['followUpNote',String(f.note||'').trim()?'':'Enter what happened.']]))return;
    if(this.followUpSaving)return;this.followUpSaving=true;
    try{
      const result=await this.authPost('/api/purchase-orders/'+encodeURIComponent(order.id)+'/follow-up',{via:f.via,note:f.note.trim(),expectedDeliveryDate:f.date||null,requestCancel:!!f.cancel});
      this.setState({followUp:null,viewPanel:null,deliveryPlan:null});await this.reloadPurchasing();this.toast(result.message);
    }catch(e){this.toast(e.message,'error');}finally{this.followUpSaving=false;}
  };
  // What to do about an awaited delivery: log the follow-up, move the date, or ask the admin to cancel.
  buildOverdueSection(order){
    const history=order.followUps||[];
    const late=this.canFollowUp(order),overdue=late&&this.deliveryOverdue(order);
    if(!late&&!history.length)return null;
    const h=React.createElement,f=this.state.followUp?.id===order.id?this.state.followUp:{};
    const set=(key,check)=>e=>{const value=check?e.target.checked:e.target.value;this.setState(s=>({followUp:{...(s.followUp?.id===order.id?s.followUp:{}),id:order.id,[key]:value}}));};
    return h('section',{className:'delivery-schedule overdue-follow-up'},[
      h('h3',null,overdue?'Overdue Delivery':late?'Follow-up':'Delivery Follow-ups'),
      late?h('p',null,overdue?'Expected '+String(order.expectedDeliveryDate).slice(0,10)+' and not yet delivered. Record your follow-up with the supplier.':'Record your follow-up with the supplier.'):null,
      late?h('div',{className:'purchase-filters'},[
        h('label',{className:'field-group'},['Followed up by *',h('select',{'data-field':'followUpVia',value:f.via||'',onChange:set('via')},[h('option',{value:''},'Select'),...['Phone','Email','In person','Online portal','Printed copy'].map(v=>h('option',{key:v,value:v},v))])]),
        h('label',{className:'field-group'},['New expected date',h('input',{type:'date',min:this.state.data?.BUSINESS_DATE,value:f.date||'',onChange:set('date')})]),
      ]):null,
      late?h('label',{className:'field-group'},['What happened *',h('textarea',{'data-field':'followUpNote',maxLength:1000,placeholder:'e.g. Called the supplier, delivery moved to Friday',value:f.note||'',onChange:set('note')})]):null,
      late&&this.state.role==='manager'?h('label',null,[h('input',{type:'checkbox',checked:!!f.cancel,onChange:set('cancel',true)}),' Ask the admin to cancel this order']):null,
      late?btn('Save Follow-up',()=>this.saveFollowUp(order),'primary'):null,
      history.length?h('ul',{className:'follow-up-history'},history.map((u,i)=>h('li',{key:i},String(u.at).slice(0,10)+' · '+u.actor+' · '+u.via+': '+u.note+(u.newDate?' (new date '+u.newDate+')':'')+(u.requestCancel?' — cancellation requested':'')))):null,
    ]);
  }
  canFollowUp(order){
    return ['manager','admin'].includes(this.state.role)&&!['Cancelled','Declined','Draft','Closed','Completed','Fully Received','Pending Approval'].includes(order.status);
  }
  buildOrderViewPopup(order){
    const h=React.createElement,panel=this.state.viewPanel,close=()=>this.setState({viewOrder:null,viewPanel:null,followUp:null});
    const supplier=(this.state.suppliersLocal||this.state.data?.SUPPLIERS||[]).find(s=>Number(s.id)===Number(order.supplierId))||{};
    const name=order.supplierName||this.purchaseSupplier(order.supplierId);
    const toggle=key=>()=>this.setState({viewPanel:panel===key?null:key});
    const facts=list=>h('dl',{className:'receiving-transaction-details'},list.map(([label,value])=>h('div',{key:label},[h('dt',null,label),h('dd',null,value)])));
    return h('dialog',{className:'inventory-batch-dialog','aria-label':'Purchase order '+order.id,ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('div',{className:'inventory-batch-dialog-header'},[h('div',null,[h('h2',null,order.id),h('p',null,name)]),h('button',{type:'button',className:'kita-button',onClick:close},'Close')]),
      h('div',{className:'inventory-batch-dialog-body'},[
        facts([['Order Date',String(order.created||'').slice(0,10)],['Expected Delivery',String(order.expectedDeliveryDate||'').slice(0,10)||'Not scheduled'],['Status',this.deliveryOverdue(order)?'Overdue':order.receipts?.length?'Partially Received':'Awaiting Delivery']]),
        table(['Product Name','Ordered','Outstanding','Unit'],(order.lines||[]).map((l,i)=>tr([td(l.name),td(l.orderedQty),td(this.receivingOutstanding(l)),td(l.unit||'')],i))),
        h('div',{className:'dialog-actions'},[this.canFollowUp(order)?btn('Follow-up',toggle('followup'),panel==='followup'?'primary':undefined):null,btn('Contact Supplier',toggle('contact'),panel==='contact'?'primary':undefined)]),
        panel==='followup'?this.buildOverdueSection(order):null,
        panel==='contact'?h('section',{className:'delivery-schedule supplier-contact'},[
          h('h3',null,'Contact Supplier'),
          facts([['Supplier',name],['Contact Person',supplier.contact||'Not recorded'],['Phone',supplier.phone?h('a',{href:'tel:'+supplier.phone},supplier.phone):'Not recorded'],['Email',supplier.email?h('a',{href:'mailto:'+supplier.email+'?subject='+encodeURIComponent('Delivery of '+order.id)},supplier.email):'Not recorded']]),
          h('a',{className:'kita-button',href:'/purchase-orders/'+encodeURIComponent(order.id)+'/order',target:'_blank',rel:'noopener'},'Print Supplier PO'),
        ]):null,
      ]),
    ]);
  }
  buildPurchaseReceiving(){
    const h=React.createElement,state=this.purchasingState();if(state)return state;
    const orders=this.state.purchaseData.orders,tab=['active','history'].includes(this.state.receivingTab)?this.state.receivingTab:'active';
    const canReceive=o=>o.lines.some(l=>this.carryoverAvailable(l)>0)&&(['Approved / Waiting for Delivery','Partially Received','Approved','Ordered','Completed','Received with Discrepancy'].includes(o.status)||(o.status==='Draft'&&o.request?.status==='Approved'));
    const pending=orders.filter(canReceive),receipts=orders.flatMap(o=>o.receipts||[]);
    const query=this.state.receivingCardSearch||'';
    const selected=this.filterPurchases(pending,true).filter(o=>this.matchesReceivingAudit(o,this.state.receivingAudit||'')).filter(o=>searchMatches([o.id,o.supplierName,this.purchaseSupplier(o.supplierId),...o.lines.map(l=>l.name)].join(' '),query)).sort((a,b)=>this.receivingActivity(b).localeCompare(this.receivingActivity(a))||String(b.id).localeCompare(String(a.id)));
    const order=orders.find(o=>o.id===this.state.purchaseReceivingId);
    const close=()=>{if(!this.receivingBusy)this.setState({purchaseReceivingId:null});};
    const receiptIds=new Set(receipts.filter(r=>r.date===this.state.data?.BUSINESS_DATE).map(r=>r.deliveryBatch||r.id));
    return h('div',{className:'receiving-workspace'},[
      moduleTitle('Stock Receiving'),
      this.state.receivingSuccess?h('div',{className:'receiving-success',role:'status'},[h('strong',null,this.state.receivingSuccess.status==='Posted'?'Stock receipt saved':'Stock receipt saved for approval'),h('p',null,this.state.receivingSuccess.message+' Reference: '+this.state.receivingSuccess.id),this.state.receivingRefreshError?h('p',{role:'alert'},this.state.receivingRefreshError):null,h('button',{type:'button',className:'kita-button',onClick:()=>this.setState({receivingSuccess:null,receivingRefreshError:''})},'Dismiss')]):null,
      h('div',{className:'receiving-card-metrics'},[kpi('Purchase Orders Awaiting Receipt',countLabel(pending.length,'PO')),kpi('Stock Receipts Today',receiptIds.size),kpi('Fully Received Purchase Orders',countLabel(orders.filter(o=>o.fulfillmentStatus==='Fully Received'||o.status==='Fully Received').length,'PO'))]),
      h('section',{className:'receiving-card-panel'},[
        h('div',{className:'receiving-card-tabs','aria-label':'Receiving views'},[
          ...[['active','To Receive'],['history','Stock Receipt History']].map(([value,label])=>h('button',{type:'button',key:value,'aria-pressed':tab===value,onClick:()=>this.setState({receivingTab:value})},label))
        ]),
        tab==='history'?h(React.Fragment,null,[this.buildStockReceiptHistory(),this.buildDeliveryHistory(orders),!receipts.length?h('p',{className:'record-empty'},'No stock receipts have been recorded.'):null]):h(React.Fragment,null,[
          h('h3',null,'Purchase Orders Awaiting Receipt'),
          null,
          h('input',{className:'receiving-card-search',type:'search','aria-label':'Search purchase orders',placeholder:'Search purchase order, supplier, or product...',value:query,onChange:e=>this.setState({receivingCardSearch:e.target.value})}),
          h('details',{className:'receiving-card-filters'},[h('summary',null,'Filter Purchase Orders'),this.purchaseFilters(true)]),
          this.recordTable('receiving-pending',['PO No.','Supplier','Order Date','Expected Delivery','Items','Quantity','Status','Actions'],this.recentPurchasesFirst(selected).map(o=>{
            const lines=o.lines.filter(l=>this.carryoverAvailable(l)>0);
            return tr([td(o.id),td(o.supplierName||this.purchaseSupplier(o.supplierId)),td(String(o.created||'').slice(0,10)),td(String(o.expectedDeliveryDate||'').slice(0,10)||'Not scheduled'),td(lines.map(l=>l.name).join(', ')),td(this.receivingQuantityLabel(lines,l=>this.carryoverAvailable(l))),
              td(badge(this.deliveryOverdue(o)?'Overdue':o.receipts?.length?'Partially Received':'Awaiting Delivery')),
              td([h('button',{type:'button',className:'kita-button kita-button--primary','data-action-tone':'blue',onClick:()=>this.openPurchaseReceiving(o)},'Receive Delivery'),h('button',{type:'button',className:'kita-button overdue-action',onClick:()=>this.setState({viewOrder:o.id,viewPanel:null,followUp:null})},'View')])],o.id);
          }),{externalSearch:true,emptyMessage:'No purchase orders match these filters.'})
        ])
      ]),order?this.buildInspectionPopup(order,close):null,this.state.viewOrder&&orders.some(o=>o.id===this.state.viewOrder)?this.buildOrderViewPopup(orders.find(o=>o.id===this.state.viewOrder)):null
    ]);
  }

  buildPurchaseHistory(){
    const h=React.createElement,state=this.purchasingState();if(state)return state;
    const orders=this.state.purchaseData.orders;
    const all=orders.flatMap(o=>(o.receipts||[]).map(r=>({o,r}))).sort((a,b)=>String(b.r.received_at||b.r.date).localeCompare(String(a.r.received_at||a.r.date))||String(b.r.id).localeCompare(String(a.r.id)));
    const query=this.state.receiptHistorySearch||'',type=this.state.receiptHistoryType||'',from=this.state.receiptHistoryFrom||'',to=this.state.receiptHistoryTo||'';
    const isReplacement=(r,o)=>receivedReplacement(this.state.purchaseData,o.id,r);
    const filtered=all.filter(({o,r})=>(!type||(type==='replacement'?isReplacement(r,o):!isReplacement(r,o)))&&(!from||r.date>=from)&&(!to||r.date<=to)&&searchMatches([r.id,stockReceiptNo(this.state.purchaseData,r.id),o.id,o.supplierName,r.receivedBy,r.remarks,...(r.lines||[]).map(l=>l.name)].join(' '),query));
    const selected=all.find(({r})=>String(r.id)===String(this.state.receiptTransactionId));
    const close=()=>this.setState({receiptTransactionId:null});
    const popup=selected?(()=>{const {o,r}=selected;return h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'receipt-transaction-title',ref:n=>{if(n&&!n.open)n.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('header',{className:'po-dialog-header'},[h('h2',{id:'receipt-transaction-title'},r.id),h('button',{type:'button',className:'kita-button','aria-label':'Close transaction',onClick:close},'Close')]),
      h('div',{className:'po-dialog-body'},[
        h('dl',{className:'receiving-transaction-details'},[['Receiving No.',r.id],['Stock Receipt No.',stockReceiptNo(this.state.purchaseData,r.id)||'—'],['PO No.',o.id],['Supplier',o.supplierName||this.purchaseSupplier(o.supplierId)],['Date and Time',this.purchaseDate(r.received_at||r.date)],['Prepared By',o.request?.requestedBy||'Not recorded'],['Received By',r.receivedBy||'Not recorded'],['Status','Posted'],['Remarks',r.remarks||'No remarks']].map(([label,value])=>h('div',{key:label},[h('dt',null,label),h('dd',null,value)]))),
        h('div',{className:'table-scroll'},table(['Product Name','Received Quantity','Stock Unit','Barcode'],(r.lines||[]).map((l,i)=>{const product=(this.state.productsLocal||this.state.data?.PRODUCTS||[]).find(p=>Number(p.id)===Number(l.productId));const pending=Number(l.deliveredQty)>0&&!product?.barcode;return tr([td(l.name||o.lines.find(p=>Number(p.productId)===Number(l.productId))?.name||l.productId),td(l.deliveredQty),td(this.purchaseUnit(l)),td(product?.barcode||(!pending?'Pending':h('div',null,[h('input',{'aria-label':'Barcode for '+(l.name||product?.name||l.productId),'data-field':'barcode-'+l.productId,value:this.state.receivingBarcodeDrafts?.[l.productId]||'',onChange:e=>this.setState(s=>({receivingBarcodeDrafts:{...(s.receivingBarcodeDrafts||{}),[l.productId]:e.target.value}}))}),btn('Register Barcode',()=>this.assignReceivedBarcode(l.productId,r.id))])))],i);})))
      ]),
      h('footer',{className:'dialog-actions'},[h('a',{className:'kita-button kita-button--primary',href:'/receipts/'+encodeURIComponent(r.id)+'/report',target:'_blank',rel:'noopener'},'Print Receipt')])
    ]);})():null;
    return h('div',{className:'receiving-workspace transaction-history-workspace'},[
      moduleTitle('Receiving History'),
      h('div',{className:'purchase-filters'},[
        h('label',null,['Transaction Type',h('select',{value:type,onChange:e=>this.setState({receiptHistoryType:e.target.value})},[['','All Types'],['receipt','Stock Receipt'],['replacement','Replacement / Substitution Receipt']].map(([value,label])=>h('option',{value,key:value},label)))]),
        ...[['receiptHistoryFrom','Receipt Date From',from],['receiptHistoryTo','Receipt Date To',to]].map(([key,label,value])=>h('label',{key},[label,h('input',{type:'date',value,onChange:e=>this.setState({[key]:e.target.value})})])),
        btn('Clear Filters',()=>this.setState({receiptHistorySearch:'',receiptHistoryType:'',receiptHistoryFrom:'',receiptHistoryTo:''})),
        btn('Refresh',()=>this.reloadPurchasing())
      ]),
      h('div',{className:'receiving-card-metrics'},[kpi('Posted PO Receipts',filtered.length),kpi('Purchase Orders Received',new Set(filtered.map(({o})=>o.id)).size),kpi('Replacement / Substitution Receipts',filtered.filter(({o,r})=>isReplacement(r,o)).length)]),
      h('input',{className:'receiving-card-search',type:'search','aria-label':'Search receipt transactions',placeholder:'Search receipt, purchase order, supplier, or user...',value:query,onChange:e=>this.setState({receiptHistorySearch:e.target.value})}),
      this.recordTable('receipt-transactions',['Receiving No.','Stock Receipt No.','Date','PO No.','Supplier','Quantity','Result','Actions'],filtered.map(({o,r})=>{
        const issues=/missing|damaged|short|excess|return/i.test(r.remarks||'');
        const quantity=this.receivingQuantityLabel(r.lines||[],l=>l.deliveredQty).replace(/(\d+) Piece\b/g,(match,n)=>n+(n==='1'?' piece':' pieces'));
        return tr([td(r.id),td(stockReceiptNo(this.state.purchaseData,r.id)||'—'),td(this.purchaseDate(r.received_at||r.date)),td(o.id),td(o.supplierName||this.purchaseSupplier(o.supplierId)),td(quantity),
          td(h('span',{className:'receipt-result','data-status-tone':issues?'pending':'success'},issues?'With issues':'Complete')),
          td(btn('View',()=>this.setState({receiptTransactionId:r.id})))],r.id);
      }),{externalSearch:true,emptyMessage:'No receipt transactions match these filters.'})
    ,popup
    ]);
  }
  cancelPurchaseRemainder=async id=>{
    const reason=await this.requestConfirmation('Cancel remaining quantities on '+id+'? Only orders without recorded receipts can be cancelled. Missing or damaged goods must be resolved through Stock Receiving.',{title:'Cancel Remaining Quantities',reason:true});if(!reason)return;
    try{const r=await this.authPost('/api/purchase-orders/'+encodeURIComponent(id)+'/cancel-remainder',{reason});await this.reloadPurchasing();this.toast(r.message);}catch(e){this.toast(e.message,'error');}
  };
  buildDeliverySchedule(order){
    if(!['manager','admin'].includes(this.state.role)||['Cancelled','Declined','Draft','Closed','Pending Approval'].includes(order.status))return null;
    const h=React.createElement,f=this.deliveryPlanFor(order),set=key=>e=>{const value=e.target.value;this.setState(s=>({deliveryPlan:{...(s.deliveryPlan?.id===order.id?s.deliveryPlan:f),[key]:value}}));};
    const field=(label,key,props={},type='input',children)=>h('label',{className:'field-group'},[label,h(type,{...props,'data-field':key,value:f[key],onChange:set(key)},children)]);
    return h('section',{className:'delivery-schedule'},[h('h3',null,'Delivery Schedule'),h('p',null,'Record when the goods are expected to arrive.'),
      h('div',{className:'purchase-filters'},[field('Expected Delivery','expectedDeliveryDate',{type:'date',min:String(order.created||'').slice(0,10)})]),
      btn(this.state.deliveryPlanSaving?'Saving...':'Save Delivery Schedule',()=>this.saveDeliveryPlan(order),'primary')]);
  }
  deliveryPlanFor(order){
    return this.state.deliveryPlan?.id===order.id?this.state.deliveryPlan:{id:order.id,expectedDeliveryDate:String(order.expectedDeliveryDate||'').slice(0,10),supplierSentDate:String(order.supplierSentDate||'').slice(0,10),supplierSentVia:order.supplierSentVia||'',supplierSentNote:order.supplierSentNote||''};
  }
  saveDeliveryPlan=async order=>{
    if(this.state.deliveryPlanSaving)return;
    const f=this.deliveryPlanFor(order);
    if(!this.checkFields([['supplierSentVia',f.supplierSentDate&&!f.supplierSentVia?'Select how it was sent.':''],['supplierSentDate',!f.supplierSentDate&&f.supplierSentVia?'Enter the date it was sent.':'']]))return;if(!await this.requestConfirmation('Save the delivery plan for '+f.id+'?',{title:'Save Delivery Plan',confirmLabel:'Save'}))return;this.setState({deliveryPlanSaving:true});
    try{const result=await this.authPost('/api/purchase-orders/'+encodeURIComponent(f.id)+'/plan',{expectedDeliveryDate:f.expectedDeliveryDate||null,supplierSentDate:f.supplierSentDate||null,supplierSentVia:f.supplierSentVia||null,supplierSentNote:f.supplierSentNote||''},'PATCH');this.setState({deliveryPlan:null});await this.reloadPurchasing();this.toast(result.message);}catch(e){this.toast(e.message,'error');}finally{this.setState({deliveryPlanSaving:false});}
  };
  buildPurchaseTracking(order,request=null){
    const h=React.createElement,r=request||order,raw=String(r.status||'');
    const cancelled=['Cancelled','Canceled','Cancel'].includes(String(order.status||''))||['Cancelled','Canceled','Cancel'].includes(raw);
    const rejected=['Declined','Rejected','Disapproved'].includes(raw);
    const approved=!rejected&&(!!r.poId||!!r.approved_at||['Approved','Approved / Waiting for Delivery','Completed','Partially Received','Fully Received','Received with Discrepancy','Closed'].includes(raw));
    const review=!approved&&!rejected&&(raw==='Review'||raw==='Under Review'||raw==='Proceed to Purchase'||Number(r.revision)>0);
    const current=cancelled?'Cancel':rejected?'Rejected':approved?'Approved':review?'Review':'Pending',index=cancelled||approved||rejected?2:review?1:0;
    const date=cancelled?(order.cancelled_at||null):index===2?(r.approved_at||r.reviewed_at):index===0?(r.requested_at||r.dateRequested||r.created):null;
    const descriptions={Cancel:'Purchase order has been cancelled.',Pending:'Submitted and awaiting evaluation.',Review:'Being reviewed; comments or corrections may be provided.',Approved:'Purchase order has been approved.',Rejected:'Purchase order has been declined.'};
    const titles={Cancel:'Cancelled',Pending:'Submitted',Review:'In Review',Approved:'Approved',Rejected:'Rejected'};
    const remarks=cancelled?order.cancellationReason||(typeof order.supplierCallback==='string'?order.supplierCallback:order.supplierCallback?.reason)||r.adminNote:rejected?r.disapprovalReason||r.adminNote:r.adminNote||r.notes;
    const finalDone=approved||rejected||cancelled;
    return h('section',{className:'po-tracking po-tracking--'+current.toLowerCase(),'aria-label':'Purchase order approval tracking'},[
      h('h3',null,'Order Status'),
      h('ol',{className:'po-tracking-steps'},['Submitted','In Review',cancelled?'Cancelled':rejected?'Rejected':'Approved'].map((label,i)=>{
        const done=i<index||(i===2&&finalDone);
        return h('li',{key:label,className:[i<=index?'is-active':'',done?'is-done':'',i===index&&!done?'is-current':'',i>0&&i<=index?'is-connected':'',i===2&&i<=index?'is-'+(cancelled?'cancelled':rejected?'rejected':'approved'):''].filter(Boolean).join(' '),'aria-current':i===index?'step':undefined},[h('span',{className:'po-tracking-dot','aria-hidden':true},done?(i===2&&(rejected||cancelled)?'\u2715':'\u2713'):String(i+1)),h('strong',null,label)]);
      })),
      h('div',{className:'po-tracking-note'},[
        h('div',{className:'po-tracking-heading'},[h('strong',null,titles[current]),date?h('span',{className:'po-tracking-date'},this.purchaseDate(date)):null]),
        h('p',{className:'po-tracking-remarks'},remarks||(rejected?'No rejection remarks recorded.':descriptions[current])),
        order!==r||['Cancelled','Draft'].includes(raw)?h('p',{className:'po-tracking-date'},'Order / delivery status: '+order.status):null])
    ]);
  }
  purchaseDate(value){
    const match=/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(value||''));
    if(!match)return value?String(value):'Not recorded';
    const day=new Date(+match[1],+match[2]-1,+match[3]).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
    return match[4]&&match[4]+match[5]!=='0000'?day+', '+match[4]+':'+match[5]:day;
  }
  purchaseSummary(fields){
    const h=React.createElement;
    return h('dl',{className:'po-summary'},fields.map(([label,value])=>h('div',{key:label},[h('dt',null,label),h('dd',null,value||'Not recorded')])));
  }
  purchaseOrderDetails(){
    const h=React.createElement,data=this.state.purchaseData,id=this.state.purchaseOrderDetail;
    if(!id||!data)return null;
    const order=data.orders.find(o=>o.id===id),request=data.requests.find(r=>r.id===id||r.poId===id),o=order||request;if(!o)return null;
    const close=()=>this.setState({purchaseOrderDetail:null});
    return h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'po-order-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('header',{className:'po-dialog-header'},[h('h2',{id:'po-order-title'},o.id),badge(o.status),h('button',{className:'kita-button','aria-label':'Close purchase order',onClick:close},'Close')]),
      h('div',{className:'po-dialog-body'},[this.purchaseSummary([['Supplier',o.supplierName||this.purchaseSupplier(o.supplierId??o.lines[0]?.supplierId)],['PO Date',String(request?.dateRequested||o.created||'').slice(0,10)],['Requested By',request?.requestedBy],['Expected Delivery',order?.expectedDeliveryDate||'Not scheduled']]),
        this.buildPurchaseTracking(o,request),
        table(['Product Name','Category','Ordered Qty','Received Qty','Unit','Unit Cost (₱)','Subtotal'],o.lines.map(l=>tr([td(l.name),td(l.category||'-'),td(l.orderedQty??l.confirmedQty??l.qty),td(l.deliveredQty||0),td(l.unit||this.purchaseUnit(l)),td(peso(l.unitCost||0)),td(peso(Number(l.orderedQty??l.confirmedQty??l.qty)*Number(l.unitCost||0)))],l.id))),
        h('p',{style:{textAlign:'right',fontWeight:800}},'Total: '+peso(o.lines.reduce((sum,l)=>sum+Number(l.orderedQty??l.confirmedQty??l.qty)*Number(l.unitCost||0),0))),
        order?this.buildDeliverySchedule(order):null,
        order?this.buildOverdueSection(order):null,
        request?.notes?h('p',null,[h('strong',null,'Purchase Notes: '),request.notes]):null,request?.disapprovalReason||request?.adminNote?h('p',null,[h('strong',null,request.disapprovalReason?'Rejection Reason: ':'Admin Note: '),request.disapprovalReason||request.adminNote]):null]),
      h('footer',{className:'dialog-actions'},[...(request?this.purchaseReviewActions(request).map(action=>h(action.type,{...action.props,onClick:()=>{close();action.props.onClick();}},...action.children)):[]),order?this.purchaseReportLink(order.id):null,order?h('a',{className:'kita-button',href:'/purchase-orders/'+encodeURIComponent(order.id)+'/order',target:'_blank',rel:'noopener'},'Print Supplier PO'):null,order&&this.state.role==='admin'&&!['Cancelled','Closed'].includes(order.status)&&!(order.receipts||[]).length&&!(this.state.purchaseData?.receipts||[]).some(r=>r.poId===order.id)&&order.lines.some(l=>this.receivingOutstanding(l)>0)?btn('Cancel Remaining',()=>{close();this.cancelPurchaseRemainder(order.id);}):null])]);
  }
  buildPurchaseOrderWorkspace(){
    const h=React.createElement,state=this.purchasingState();if(state)return state;
    const requests=this.state.purchaseData.requests||[],posted=this.state.purchaseData.orders;
    const orders=this.filterPurchases([...posted.map(o=>({...o,sourceRequest:requests.find(r=>r.id===o.id||r.poId===o.id),posted:true})),...requests.filter(r=>!posted.some(o=>o.id===(r.poId||r.id))).map(r=>({...r,created:r.dateRequested,sourceRequest:r,posted:false}))]);
    const field=(key,label,options)=>h('label',null,[label,options?h('select',{value:this.state[key]||'',onChange:e=>this.setState({[key]:e.target.value})},options.map(([value,title])=>h('option',{key:value,value},title))):h('input',{type:'date',value:this.state[key]||'',onChange:e=>this.setState({[key]:e.target.value})})]);
    return h('div',{className:'inventory-workspace purchase-order-workspace'},[moduleTitle('Purchase Orders'),
      h('div',{className:'po-filter-panel'},[h('div',{className:'po-filter-fields'},[
        field('purchaseSupplierFilter','Supplier',[['','All Suppliers'],...(this.state.data?.SUPPLIERS||[]).map(s=>[s.id,s.name])]),
        field('purchaseStatusFilter','Status',[['','All Statuses'],...['Pending Approval','Approved / Waiting for Delivery','Declined','Completed','Partially Received','Fully Received','Received with Discrepancy','Draft','Closed','Cancelled'].map(s=>[s,statusLabel(s)])]),field('purchaseFrom','PO Date From'),field('purchaseTo','PO Date To')]),
        h('div',{className:'po-filter-bottom'},[h('input',{type:'search','aria-label':'Search purchase records',placeholder:'Search purchase records...',value:this.state.tableViews['purchase-order-workspace']?.query||'',onChange:e=>this.setTableView('purchase-order-workspace',{query:e.target.value,page:1})}),h('div',{className:'po-filter-actions'},[btn('Clear Filters',()=>{this.setState({purchaseSupplierFilter:'',purchaseStatusFilter:'',purchaseFrom:'',purchaseTo:''});this.setTableView('purchase-order-workspace',{query:'',page:1});}),btn('Refresh',()=>this.reloadPurchasing())])])]),
      this.recordTable('purchase-order-workspace',['PO No.','Order Date','Supplier','Items','Expected Delivery','Status','Actions'],this.recentPurchasesFirst(orders).map(o=>tr([td(o.id),td(String(o.sourceRequest?.dateRequested||o.created||'').slice(0,10)),td(o.supplierName||this.purchaseSupplier(o.supplierId??o.lines[0]?.supplierId)),td(o.lines.length),td(o.expectedDeliveryDate||'Not scheduled'),td(badge(o.status)),td(h('div',{className:'po-row-actions'},[btn('View',()=>this.setState({purchaseOrderDetail:o.id}))]))],o.id)),{externalSearch:true}),this.purchaseOrderDetails(),this.purchaseReviewDetails()]);
  }
  loadSupplierAccounts=async()=>{
    this.setState({supplierAccountsLoading:true,supplierAccountsError:''});
    try{const r=await this.sessionFetch('/api/supplier-accounts',{headers:{Accept:'application/json'},cache:'no-store'});const body=await r.json();if(!r.ok)throw Error(body.message||'Unable to load supplier accounts.');this.setState({supplierAccountsData:body});}catch(e){this.setState({supplierAccountsError:e.message});}finally{this.setState({supplierAccountsLoading:false});}
  };
  paymentHistoryTable(d,selectedSupplier){const h=React.createElement;return this.recordTable('supplier-payment-history',['Date','Receiving No.','Type','Amount','Reference','Remarks'],(d?.settlements||[]).filter(e=>!selectedSupplier||(d?.receipts||[]).some(r=>r.id===e.receiptId&&String(r.supplierId)===selectedSupplier)).map(e=>tr([td(e.date),td(e.receiptId),td(e.kind),td(peso(e.amount)),td(e.reference),td(e.voidedAt?'Voided: '+e.voidReason:e.notes)],e.id)));}
  buildSupplierAccounts(supplierId=null){
    const h=React.createElement,s=this.state,d=s.supplierAccountsData;
    const embedded=supplierId!==null,selectedSupplier=embedded?String(supplierId):s.accountSupplier||'';
    const rows=(d?.balances||[]).filter(r=>!selectedSupplier||String(r.supplierId)===selectedSupplier);
    const detail=rows.find(r=>String(r.id)===String(s.supplierBalanceDetail));
    const amount=r=>r.balance==null?'Needs Review':peso(r.balance);
    const sub=embedded&&s.supplierBalanceView==='payments'?'payments':'balance';
    const subTabs=embedded?h('div',{style:{display:'flex',gap:8,margin:'0 0 12px'}},[['balance','Balance'],['payments','Payment History']].map(([k,l])=>h('button',{key:k,type:'button',className:'kita-button kita-button--'+(sub===k?'primary':'ghost'),'data-action-tone':sub===k?'blue':'outline','aria-pressed':sub===k,onClick:()=>this.setState({supplierBalanceView:k})},l))):null;
    return h('div',{className:embedded?'supplier-balance-panel':'inventory-workspace'},[embedded?h('div',{style:{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}},[h('h3',null,'Supplier Balance'),btn('Reports / Export',()=>this.setState({screen:'admReports',reportFilters:{type:'payables',supplierId:String(supplierId)}}),'primary')]):moduleTitle('Supplier Balance'),
      embedded?null:h('div',{className:'purchase-filters'},[embedded?null:h('label',null,['Supplier',h('select',{value:s.accountSupplier||'',onChange:e=>this.setState({accountSupplier:e.target.value,supplierBalanceDetail:null})},[h('option',{value:''},'All suppliers'),...(s.data?.SUPPLIERS||[]).map(v=>h('option',{value:v.id},v.name))])]),btn('Refresh',this.loadSupplierAccounts),btn('Reports / Export',()=>this.setState({screen:'admReports',reportFilters:{type:'payables',supplierId:selectedSupplier}}))]),
      s.supplierAccountsLoading&&!d?h('p',{role:'status'},'Loading supplier balances...'):null,
      s.supplierAccountsError?h('p',{role:'alert'},s.supplierAccountsError):null,
      h('div',{className:'receiving-card-metrics'},[kpi('Supplier Balance',peso(rows.reduce((n,r)=>n+Number(r.balance||0),0))),kpi('Missing Item Value',peso(rows.reduce((n,r)=>n+(r.balance==null?0:Number(r.missingQty)*Number(r.unitCost)),0))),kpi('Damaged Item Value',peso(rows.reduce((n,r)=>n+(r.balance==null?0:Number(r.damagedQty)*Number(r.unitCost)),0))),kpi('Items Needing Review',rows.filter(r=>r.status==='Needs Review').length)]),
      subTabs,
      sub==='payments'?this.paymentHistoryTable(d,selectedSupplier):this.recordTable('supplier-balances',['Supplier','PO No.','Product Name','Missing Qty','Damaged Qty','Supplier Balance','Status','Actions'],rows.map(r=>tr([td(r.supplier),td(r.reportPo),td(r.name),td(r.missingQty??'Needs Review'),td(r.damagedQty??'Needs Review'),td(amount(r)),td(badge(r.status)),td(btn('View Supplier Balance',()=>this.setState({supplierBalanceDetail:r.id})))],r.id))),
      detail&&sub==='balance'?h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'supplier-balance-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();this.setState({supplierBalanceDetail:null});}},[
        h('header',{className:'po-dialog-header'},[h('h2',{id:'supplier-balance-title'},detail.supplier+' / '+detail.reportPo),btn('Close',()=>this.setState({supplierBalanceDetail:null}))]),
        h('div',{className:'po-dialog-body'},[h('p',null,detail.name+' / '+amount(detail)),h('p',null,detail.remarks),this.recordTable('supplier-obligation-history',['Date and Time','Type','Accepted Qty','Damaged Qty','Remarks'],(detail.history||[]).map(e=>tr([td(e.created_at),td(e.type),td(e.accepted),td(e.damaged),td(e.reason||'')],e.id)))]),
        h('footer',{className:'dialog-actions'},[btn('Close',()=>this.setState({supplierBalanceDetail:null}))])]):null,
      embedded?null:h('details',null,[h('summary',null,'Historical Payment and Credit Entries'),this.paymentHistoryTable(d,selectedSupplier)])]);
  }
  buildPurchaseStatusList(declined=false){
    const h=React.createElement,state=this.purchasingState();if(state)return state;
    const records=this.filterPurchases(this.state.purchaseData.requests,true).filter(r=>declined?['Declined','Disapproved'].includes(r.status):!!r.poId);
    return h('div',null,[moduleTitle(declined?'Rejected Purchase Requests':'Approved Purchase Requests'),this.buildAdminRequestTabs(),this.purchaseFilters(false,true),this.recordTable('purchase-status',['PO No.','Supplier','PO Date',declined?'Date Rejected':'Date Approved','Received Batches','Status',declined?'Rejection Reason':'Reviewed By','Actions'],this.latestReviewedFirst(records).map(r=>{
      const batches=String(this.purchaseBatchSummary(r.poId||r.id)).split(', ');
      return tr([td(r.poId||r.id),td(r.supplierName||this.purchaseSupplier(r.lines[0]?.supplierId)),td(this.purchaseDate(r.requested_at||r.dateRequested)),td(this.purchaseDate(r.approved_at||r.reviewed_at)),td(batches.length>1?batches[0]+' +'+(batches.length-1)+' more':batches[0]),td(badge(r.status)),td(declined?r.disapprovalReason||r.adminNote||'Not recorded':r.approvedBy||'Not recorded'),td(this.purchaseRequestActions(r))],r.id);
    })),this.purchaseRequestDetails()]);
  }

  buildMgrRequest(){ return this.buildPurchaseRequests(); }
  purchaseProductRank=p=>this.sellableStock(p)<=0?0:(p.needsReorder??this.sellableStock(p)<=Number(p.minStock||0))?1:2;
  purchaseProductStockLabel=p=>this.purchaseProductRank(p)===0?'Out of Stock':this.purchaseProductRank(p)===1?'Low Stock':'';
  registerProductFromPurchase=e=>{e?.preventDefault();this.setState({registrationFromPurchase:true,itemPickerOpen:false,productPickerOpen:false,screen:'mgrRegistration',sidebarOpen:false});};
  continuePurchaseRegistration=()=>this.setState({screen:'mgrRequest',registrationFromPurchase:false,itemPickerOpen:true,productPickerOpen:false,sidebarOpen:false});
  buildItemPickerModal(){
    const h=React.createElement,s=this.state,d=s.purchaseItemDraft||{};
    const products=s.data.PRODUCTS.filter(p=>p.status==='Active'&&!p.archivedAt);
    const eligible=this.suppliersForProduct;
    const product=products.find(p=>String(p.id)===String(d.productId));
    const suppliers=product?eligible(product):(s.data.SUPPLIERS||[]).filter(v=>v.status==='Active'&&!v.archivedAt&&(!s.purchaseSupplyCategory||this.suppliersForCategory(s.purchaseSupplyCategory).some(match=>String(match.id)===String(v.id))));
    const supplier=String(s.newReqCart.length?s.newReqSupplier:d.supplierId||'');
    const costFor=(p,id)=>s.data.SUPPLIERS.find(v=>String(v.id)===String(id))?.products?.find(l=>String(l.productId)===String(p.id))?.costPrice??p.unitPrice??0;
    const select=p=>{const choices=eligible(p),id=s.newReqCart.length?String(s.newReqSupplier):supplier&&choices.some(v=>String(v.id)===supplier)?supplier:choices.length===1?String(choices[0].id):'';
      this.setState({purchaseItemDraft:{productId:p.id,supplierId:id,qty:Math.max(1,Number(p.minStock||0)-this.sellableStock(p)),unitCost:costFor(p,id)},productPickerOpen:false,productPickerIndex:0,purchaseItemError:''});};
    const filtered=products.filter(p=>(!s.purchaseSupplyCategory||p.category===s.purchaseSupplyCategory)&&(!supplier||eligible(p).some(v=>String(v.id)===supplier)));
    const changeSupplier=id=>{const keep=product&&(!id||eligible(product).some(v=>String(v.id)===id));this.setState({purchaseItemDraft:keep?{...d,supplierId:id,unitCost:costFor(product,id)}:{supplierId:id},productPickerOpen:false,productPickerIndex:0,purchaseItemError:product&&!keep?'Item cleared. Select a product supplied by this supplier.':''});};
    const matching=filtered.filter(p=>searchMatches(this.productLabel(p)+' '+p.category+' '+(p.barcode||'')+' '+(p.sku||''),s.itemPickerSearch||'')).sort((a,b)=>this.purchaseProductRank(a)-this.purchaseProductRank(b)||this.productLabel(a).localeCompare(this.productLabel(b))||Number(a.id)-Number(b.id));
    const active=Math.min(s.productPickerIndex||0,Math.max(0,matching.length-1));
    const productKeys=e=>{
      if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        e.preventDefault();const index=e.key==='Home'?0:e.key==='End'?matching.length-1:!s.productPickerOpen?(e.key==='ArrowDown'?0:matching.length-1):(active+(e.key==='ArrowDown'?1:-1)+matching.length)%Math.max(1,matching.length);
        this.setState({productPickerOpen:true,productPickerIndex:Math.max(0,index)});
      }else if(e.key==='Enter'||(e.key===' '&&e.target?.type!=='search')){
        e.preventDefault();if(s.productPickerOpen&&matching[active])select(matching[active]);else this.setState({productPickerOpen:true});
      }else if(e.key==='Escape'&&s.productPickerOpen){e.preventDefault();e.stopPropagation();this.setState({productPickerOpen:false});}
    };
    const stockBadge=p=>this.purchaseProductStockLabel(p)?h('span',{className:'po-product-stock-badge'},[h('span',{'aria-hidden':true},'! '),this.purchaseProductStockLabel(p)]):null;
    const line=product?{...d,productId:product.id,name:this.productLabel(product),qty:d.qty??1}:null;
    const stock=line?this.purchaseUnit(line):'',unit=d.orderUnit||stock;
    const set=(key,value)=>this.setState({purchaseItemDraft:{...d,[key]:value},purchaseItemError:''});
    const field=(label,input)=>h('label',null,[h('span',null,label),input]);
    const save=()=>{
      const count=Number(d.qty??1),price=Number(d.unitCost??product?.unitPrice??0),per=Number(d.stockUnitsPerOrder);
      markFields([['pi-product',product?'':'Select a product.'],['pi-supplier',supplier?'':'Select a supplier.'],['pi-qty',Number.isInteger(count)&&count>=1&&count<=1000000?'':'Enter a whole quantity above zero.'],['pi-cost',Number.isFinite(price)&&price>=0?'':'Enter a valid cost.'],['pi-pieces',Number.isInteger(per)&&per>=1?'':'Enter how many pieces are inside.']]);
      if(!product||!eligible(product).some(v=>String(v.id)===supplier)){this.setState({purchaseItemError:s.newReqCart.length?'This item needs a separate PO or a saved link to the current supplier.':'Select an eligible supplier for this item. Register its supplier link if none is available.'});return;}
      const qty=Number(d.qty??1),cost=Number(d.unitCost??product.unitPrice??0),factor=Number(d.stockUnitsPerOrder);
      if(!Number.isInteger(qty)||qty<1||qty>1000000||!Number.isFinite(cost)||cost<0||(this.requestUsesPackage({...line,orderUnit:unit})&&(!Number.isInteger(factor)||factor<1||qty*factor>1000000))){this.setState({purchaseItemError:'Enter a positive whole quantity, valid cost, and stock units per package when required.'});return;}
      if(s.newReqCart.some(v=>v.productId===product.id)){this.setState({purchaseItemError:'This item is already in the order. Update its quantity in the table.'});return;}
      this.purchaseSubmissionKey=null;
      this.setState({newReqSupplier:supplier,newReqCart:[...s.newReqCart,{...line,category:product.category,supplierId:supplier,qty,unitCost:cost,orderUnit:unit}],itemPickerOpen:false});
    };
    return h('dialog',{className:'po-item-dialog','aria-labelledby':'po-item-title',ref:n=>{if(n&&!n.open)n.showModal();},onCancel:e=>{e.preventDefault();this.closeItemPicker();}},[
      h('header',null,[h('div',null,[h('h2',{id:'po-item-title'},'Add Product to Purchase Request'),h('small',null,'Select a registered product and review its supplier, quantity, and purchase cost.')]),h('button',{type:'button',className:'po-close','aria-label':'Close',onClick:this.closeItemPicker},'\u00d7')]),
      h('div',{className:'po-item-fields'},[
        field('Supply Category',h('select',{'aria-label':'Supply Category',value:s.purchaseSupplyCategory||'',onChange:e=>this.setState({purchaseSupplyCategory:e.target.value,purchaseItemDraft:s.newReqCart.length?{supplierId:s.newReqSupplier}:{},productPickerOpen:false,purchaseItemError:''})},[h('option',{value:''},'All supply categories'),...(s.data.CATEGORIES||[]).filter(c=>c.status==='Active').map(c=>h('option',{value:c.name,key:c.name},c.name))])),
        field('Search Products',h('input',{id:'po-product-search',type:'search',value:s.itemPickerSearch||'',placeholder:'Search by product, category, or barcode','aria-controls':'po-product-options',onBlur:e=>{if(e.relatedTarget?.id!=='po-product-combobox')this.setState({productPickerOpen:false});},onFocus:()=>this.setState({productPickerOpen:true}),onKeyDown:productKeys,onChange:e=>this.setState({itemPickerSearch:e.target.value,productPickerOpen:true,productPickerIndex:0})})),
        h('div',{className:'po-product-field'},[
          h('label',{id:'po-product-label',htmlFor:'po-product-combobox'},'Product *'),
          h('div',{className:'po-product-picker'},[
            h('button',{type:'button',id:'po-product-combobox',className:'po-product-trigger','data-field':'pi-product',role:'combobox','aria-labelledby':'po-product-label','aria-controls':'po-product-options','aria-expanded':!!s.productPickerOpen,'aria-haspopup':'listbox','aria-activedescendant':s.productPickerOpen&&matching[active]?'po-product-option-'+matching[active].id:undefined,onClick:()=>this.setState({productPickerOpen:!s.productPickerOpen}),onKeyDown:productKeys,onBlur:e=>{if(e.relatedTarget?.id!=='po-product-search')this.setState({productPickerOpen:false});}},[h('span',null,product?this.productLabel(product):'Select a product...'),product?stockBadge(product):null,h('span',{'aria-hidden':true},'v')]),
            s.productPickerOpen?h('ul',{id:'po-product-options',className:'po-product-options',role:'listbox','aria-labelledby':'po-product-label'},matching.length?matching.map((p,i)=>h('li',{key:p.id,id:'po-product-option-'+p.id,role:'option','data-product-id':p.id,'aria-selected':String(d.productId)===String(p.id),className:(i===active?'is-active ':'')+(this.purchaseProductRank(p)<2?'needs-stock':''),ref:n=>{if(n&&i===active)n.scrollIntoView?.({block:'nearest'});},onMouseDown:e=>e.preventDefault(),onMouseEnter:()=>this.setState({productPickerIndex:i}),onClick:()=>select(p)},[h('div',{className:'po-product-option-heading'},[h('strong',null,this.productLabel(p)),stockBadge(p)]),h('small',null,(p.category||'Uncategorized')+' | Available: '+this.sellableStock(p)+' '+(p.stockUnit||p.unit||'units')+' | Minimum Stock: '+Number(p.minStock||0))])):h('li',{className:'po-product-empty'},'No products match the selected supplier and search.')):null
          ]),
          h('small',{className:'po-product-help'},'Low stock appears first.')
        ]),
        h('div',{className:'po-field-pair'},[
          field('Category',h('input',{readOnly:true,value:product?.category||''})),
          field('Subcategory',h('input',{readOnly:true,value:product?(s.data.SUBCATEGORIES||[]).find(v=>String(v.id)===String(product.subcategoryId))?.name||'Without Subcategory':''}))
        ]),
        field('Supplier *',h('select',{'data-field':'pi-supplier',value:supplier,disabled:!!s.newReqCart.length,onChange:e=>changeSupplier(e.target.value)},[h('option',{value:''},'Select a supplier...'),...suppliers.map(v=>h('option',{key:v.id,value:v.id},v.name))])),
        product&&!eligible(product).length?h('p',{role:'status'},'No active supplier is linked to this item. Go to Suppliers → View Supplier → Products → + Add Product.'):null,
        product&&s.newReqCart.length&&!eligible(product).some(v=>String(v.id)===supplier)?h('p',{role:'status'},'This item is not linked to the current PO supplier. Create a separate PO.'):null,
        product?h('small',null,'Cost uses the supplier price when recorded; otherwise the product cost.'):null,
        h('div',{className:'po-field-triple'},[
          field('Purchase Unit',h('div',null,[h('select',{value:unit,disabled:!product,onChange:e=>this.setState({purchaseItemDraft:{...d,orderUnit:e.target.value,stockUnitsPerOrder:'',piecesPerBox:''},purchaseItemError:''})},[...new Set([stock,product?.purchaseUnit,'Box','Case','Pack'].filter(Boolean))].map(v=>h('option',{value:v,key:v},v))),line&&this.requestUsesPackage({...line,orderUnit:unit})?h('div',null,[h('span',null,'Pieces inside each '+unit),h('input',{'aria-label':'Pieces inside each '+unit,'data-field':'pi-pieces',type:'number',min:1,max:1000000,step:1,required:true,value:d.stockUnitsPerOrder??'',onChange:e=>set('stockUnitsPerOrder',e.target.value)})]):null])),
          field('Quantity *',h('div',{className:'po-quantity'},[h('button',{type:'button','aria-label':'Decrease quantity',onClick:()=>set('qty',Math.max(1,Number(d.qty||1)-1))},'-'),h('input',{'data-field':'pi-qty',type:'number',min:1,step:1,value:d.qty??1,onChange:e=>set('qty',e.target.value)}),h('button',{type:'button','aria-label':'Increase quantity',onClick:()=>set('qty',Math.min(1000000,Number(d.qty||1)+1))},'+')])),
          field('Unit Cost (₱) *',h('input',{'data-field':'pi-cost',type:'number',min:0,step:'0.01',value:d.unitCost??product?.unitPrice??0,onChange:e=>set('unitCost',e.target.value)}))
        ]),
        h('div',{className:'po-registration-row'},[h('span',null,'Product not registered?'),h('a',{className:'po-registration-link',href:'#product-registration',onClick:this.registerProductFromPurchase},'Register Product First')]),
        h('output',{className:'po-estimate','aria-live':'polite'},'Est. Subtotal: ₱'+(line&&(!this.requestUsesPackage({...line,orderUnit:unit})||Number(d.stockUnitsPerOrder)>0)?(Number(d.qty||1)*Number(d.unitCost??product.unitPrice??0)*(this.requestUsesPackage({...line,orderUnit:unit})?Number(d.stockUnitsPerOrder):1)).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2}):'0.00')),
        s.purchaseItemError?h('p',{role:'alert',className:'po-item-error'},s.purchaseItemError):null
      ]),
      h('footer',null,[btn('Cancel',this.closeItemPicker),btn('Add Product',save,'primary')])
    ]);
  }
  buildMgrPO(){ return this.buildPurchaseReceiving(); }
  loadInventoryWorkflows=async()=>{
    this.setState({workflowLoading:true,workflowError:''});
    try{const r=await this.sessionFetch('/api/inventory/workflows',{headers:{Accept:'application/json'}});const body=await r.json();if(!r.ok)throw new Error(body.message||'Could not load inventory workflows');this.setState({inventoryWorkflows:body});}
    catch(e){this.setState({workflowError:e.message});}finally{this.setState({workflowLoading:false});}
  };
  saveInventoryWorkflow=async(path,payload)=>{
    if(this.workflowBusy)return;
    {const t=String(payload?.type||'').trim(),act=String(payload?.action||'').trim();
     const [title,msg,label,danger]=path==='counts'?['Start Inventory Count','Start a new '+(payload?.mode||'Cycle')+' inventory count?','Start',false]
       :path.startsWith('counts/')?(act==='Cancel'?['Cancel Count','Cancel this inventory count? Entered counts are discarded.','Cancel Count',true]:['Complete Count','Complete this count? Stock on hand will be adjusted to the counted quantities.','Complete',false])
       :['Record Inventory Action','Record this '+(t||'inventory')+' action? Stock will change immediately.','Record',/write|dispos|return|recall/i.test(t)];
     if(!await this.requestConfirmation(msg,{title,confirmLabel:label,danger}))return;}
    if(this.workflowBusy)return;
    this.workflowBusy=true;this.setState({workflowSaving:true,workflowError:''});
    try{const r=await this.authPost('/api/inventory/workflows/'+path,payload);this.toast(r.message);this.setState({workflowForm:{},workflowKey:null,countValues:{},countReason:''});await Promise.all([this.loadInventoryWorkflows(),this.reloadCatalog()]);}
    catch(e){this.setState({workflowError:e.message});}finally{this.workflowBusy=false;this.setState({workflowSaving:false});}
  };
  inventoryBatchGroups=rows=>{
    const groups=new Map();
    rows.forEach(row=>{const batch=row.batchNumber||'Unnumbered batch #'+row.id;if(!groups.has(batch))groups.set(batch,[]);groups.get(batch).push(row);});
    return [...groups].map(([batch,items])=>({batch,items}));
  };
  groupedBatchTables=(key,rows,headers,renderRow,allOptions={})=>{
    const {dialogExtra,...options}=allOptions;
    const h=React.createElement,groups=this.inventoryBatchGroups(rows);
    const close=()=>this.setState({viewingBatch:null});
    return groups.length?h('div',{className:'inventory-batch-groups'},groups.map(({batch,items})=>{
      const id=key+'-'+batch,summary=countLabel(new Set(items.map(r=>r.productId)).size,'product')+' / '+items.length+(items.length===1?' stock entry':' stock entries');
      const print=()=>h('a',{className:'kita-button batch-print-button',href:'/inventory/batches/'+encodeURIComponent(items[0].id)+'/print',target:'_blank',rel:'noopener'},'Print batch');
      return h('div',{key:batch,className:'inventory-batch-group'},[
        h('div',{className:'inventory-batch-summary'},[
          h('div',{className:'inventory-batch-info'},[h('strong',null,batch),h('span',null,summary),h('small',null,items[0].receivedAt||items[0].receivedDate||'')]),
          h('div',{className:'inventory-batch-actions'},[h('button',{type:'button',className:'kita-button batch-view-button','aria-haspopup':'dialog','aria-label':'View '+batch,onClick:()=>this.setState({viewingBatch:id})},'View Details')]),
        ]),
        this.state.viewingBatch===id?h('dialog',{className:'inventory-batch-dialog','aria-label':'Batch '+batch,ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
          h('div',{className:'inventory-batch-dialog-header'},[h('div',null,[h('h2',null,batch),h('p',null,summary)]),h('div',{className:'inventory-batch-actions'},[h('button',{type:'button',className:'kita-button',autoFocus:true,onClick:close},'Close')])]),
          h('div',{className:'inventory-batch-dialog-body',tabIndex:0,'aria-label':'Batch items, scroll for more'},[this.recordTable(id,headers,items.map(renderRow),options),dialogExtra?dialogExtra(items):null]),
          h('footer',{className:'inventory-batch-dialog-footer'},[print()]),
        ]):null,
      ]);
    })):h('p',{className:'record-empty'},'No batches match these filters.');
  };
  buildInventoryWorkflows(tab){
    const h=React.createElement,s=this.state,d=s.inventoryWorkflows,f=s.workflowForm||{};
    const set=(key,value)=>this.setState({workflowForm:{...f,[key]:value},workflowKey:null});
    const field=(key,label,type='text')=>h('label',{className:'field-group'},[label,h('input',{type,'data-field':'wf-'+key,value:f[key]||'',min:1,onChange:e=>set(key,e.target.value)})]);
    const select=(key,label,options)=>h('label',{className:'field-group'},[label,h('select',{'data-field':'wf-'+key,value:f[key]||'',onChange:e=>set(key,e.target.value)},[h('option',{value:''},'Select'),...options.map(([value,text])=>h('option',{value,key:value},text))])]);
    const action=(label,fn,className='kita-button')=>h('button',{className,disabled:!!s.workflowSaving,onClick:fn},label);
    // Same layout as Product Registration: a labelled card with a two-column grid.
    const formGroup=(label,control)=>h('div',{key:label,className:'field-group'},[h('label',null,label),control]);
    const formField=(key,label,type='text')=>formGroup(label,h('input',{type,'data-field':'wf-'+key,value:f[key]||'',min:1,onChange:e=>set(key,e.target.value)}));
    const formSelect=(key,label,options)=>formGroup(label,h('select',{'data-field':'wf-'+key,value:f[key]||'',onChange:e=>set(key,e.target.value)},[h('option',{value:''},'Select'),...options.map(([value,text])=>h('option',{value,key:value},text))]));
    const common=[h('div',{className:'page-toolbar'},[btn('Refresh Records',this.loadInventoryWorkflows)]),s.workflowError?h('p',{role:'alert'},s.workflowError):null];
    if(s.workflowLoading&&!d)return h('div',null,[...common,loadingStatus('Loading inventory records...')]);
    if(!d)return h('div',null,[...common,h('p',null,'Load inventory records to continue.')]);
    if(tab==='expiry'){
      const days=Number(s.expiryDays??s.data?.EXPIRY_ALERT_DAYS??30),batches=d.batches.filter(b=>b.expiryDate&&Math.ceil((new Date(b.expiryDate)-new Date(d.today))/86400000)<=days).sort((a,b)=>a.expiryDate.localeCompare(b.expiryDate));
      return h('div',null,[...common,h('a',{className:'kita-button',href:'/reports/data?type=expiry&format=print&to='+new Date(new Date(d.today+'T00:00:00Z').getTime()+days*86400000).toISOString().slice(0,10),target:'_blank',rel:'noopener'},'Print Expiration Report'),this.buildExpirySettings(),h('label',null,['Show expiry within days (including expired stock)',h('input',{type:'number',min:0,max:3650,value:days,onChange:e=>this.setState({expiryDays:Math.max(0,Number(e.target.value)||0)})})]),this.recordTable('live-expiry',['Product ID','Product Name','Category','Manufacturer','Batch','Expiration Date','Days Left','Remaining','Unit','Status','Actions'],batches.map(b=>tr([td(b.productId),td(b.name),td(b.category||'Not recorded'),td(b.manufacturer||'Not recorded'),td(b.batchNumber||'No batch label'),td(b.expiryDate),td(Math.ceil((new Date(b.expiryDate)-new Date(d.today))/86400000)),td(b.quantityRemaining),td(b.stockUnit),td(b.expiryDate<=d.today?'Expired - blocked':Math.ceil((new Date(b.expiryDate)-new Date(d.today))/86400000)<=Number(s.data?.EXPIRY_ALERT_DAYS??30)?'Near Expiry':'Good'),td(btn('Pull Out',()=>this.setState({invTab:'writeoffs',workflowKey:null,workflowForm:{type:'Disposal',batchId:b.id,quantity:b.quantityRemaining,reason:b.expiryDate<=d.today?'Expired stock':'Short shelf life - manual pull-out'}})))],b.id)),{columnPicker:true,defaultHidden:['Product ID','Category','Manufacturer']})]);
    }
    if(tab==='reconciliation'){
      return h('div',null,[...common,null,
        h('div',{className:'purchase-filters'},[select('mode','Count Type',[['Cycle','Cycle'],['Blind','Blind (expected counts hidden)'],['Full','Full inventory']]),select('category','Category (blank = all)',(s.data.CATEGORIES||[]).filter(c=>c.status!=='Inactive'&&!c.archivedAt).map(c=>[c.name,c.name])),action('Start count',()=>this.saveInventoryWorkflow('counts',{mode:f.mode||'Cycle',category:f.category||null}))]),
        ...d.counts.map(c=>card([h('h3',null,'Count #'+c.id+' / '+c.mode+' / '+statusLabel(c.status)),h('p',null,c.created_at+' | '+c.actor),this.recordTable('count-'+c.id,['Product Name',...(c.mode==='Blind'&&c.status==='Open'?[]:['Expected']),'Physical count',...(c.status==='Completed'?['Variance']:[])],c.lines.map(l=>tr([td(this.countedProductLabel(l)),...(c.mode==='Blind'&&c.status==='Open'?[]:[td(l.expected)]),td(c.status==='Open'?h('input',{'aria-label':'Count '+l.name,'data-field':'count-'+c.id+'-'+l.id,type:'number',min:0,step:1,value:s.countValues?.[l.id]??'',onChange:e=>this.setState({countValues:{...this.state.countValues,[l.id]:e.target.value}})}):l.counted??'-'),...(c.status==='Completed'?[td(l.counted-l.expected)]:[])],l.id))),c.status==='Open'?h('div',null,[h('label',null,['Reason / Investigation Notes',h('textarea',{value:s.countReason||'',onChange:e=>this.setState({countReason:e.target.value})})]),action('Complete and reconcile',async()=>{markFields(c.lines.map(l=>['count-'+c.id+'-'+l.id,String(s.countValues?.[l.id]??'').trim()===''?'Required':'']));if(c.lines.some(l=>String(s.countValues?.[l.id]??'').trim()==='')){this.setState({workflowError:'Count every item, including zero quantities.'});return;}if(await this.requestConfirmation('Apply this physical count to inventory?'))this.saveInventoryWorkflow('counts/'+c.id,{action:'Complete',reason:s.countReason||'',lines:c.lines.map(l=>({productId:l.productId,counted:Number(s.countValues[l.id])}))});}),action('Cancel count',()=>this.saveInventoryWorkflow('counts/'+c.id,{action:'Cancel',reason:s.countReason||'Count cancelled'}))]):h('p',null,c.reason)]))]);
    }
    const recall=tab==='recall';
    const groups=this.inventoryBatchGroups(d.batches);
    const batchSearch=(s.recallSearch||'').trim().toLowerCase();
    const visibleRecallBatches=recall?d.batches.filter(b=>!batchSearch||[b.batchNumber,b.lotNumber,b.name,String(b.id)].some(value=>String(value||'').toLowerCase().includes(batchSearch))):[];
    return h('div',null,[...(recall?common:common.slice(1)),recall?this.buildRecallTrace():null,recall?h('label',{className:'field-group'},['Recall Reason *',h('input',{'aria-label':'Recall reason','data-field':'recallReason',maxLength:2000,value:s.recallReason||'',placeholder:'Required before recalling or releasing a batch',onChange:e=>this.setState({recallReason:e.target.value})})]):null,recall?this.recordTable('recall-history',['Reference','Date','Product Name','Batch','Action','Reason','Recorded By'],d.events.filter(e=>['Recall','Release recall'].includes(e.type)).map(e=>tr([td('INV-'+e.id),td(e.created_at),td(e.name),td(e.batchNumber||'Batch #'+e.batchId),td(e.type),td(e.reason),td(e.actor)],e.id))):null,
      recall?null:h('div',{className:'registration-page stock-action'},[h('fieldset',{className:'form-section'},[h('legend',null,[h('span',{key:'title'},'Record stock action'),h('span',{key:'refresh'},btn('Refresh Records',this.loadInventoryWorkflows))]),h('div',{className:'form-grid'},[formSelect('type','Action *',[['Write-off','Write-off'],['Disposal','Disposal'],['Supplier return','Return to original supplier'],['Transfer','Transfer out']]),formGroup('Batch *',h('select',{'data-field':'wf-batchId',value:f.batchId||'',onChange:e=>set('batchId',e.target.value)},[h('option',{value:''},'Select a product entry'),...groups.map(({batch,items})=>h('optgroup',{key:batch,label:batch},items.map(b=>h('option',{key:b.id,value:b.id},b.name+' / '+(b.batchNumber||'Batch #'+b.id)+' / Expiry '+(b.expiryDate||'none')+' / on hand '+(b.stockOnHand??b.quantityRemaining)+' / '+(b.eligibility||'Eligible')))))])),formField('quantity','Quantity *','number'),formField('reason','Reason *'),f.type==='Transfer'?formField('destination','Destination *'):f.type==='Supplier return'?formGroup('Destination (supplier of the batch)',h('input',{type:'text',readOnly:true,'aria-label':'Destination supplier',value:(()=>{const batch=d.batches.find(b=>String(b.id)===String(f.batchId));return !batch?'Select a batch first':(s.data.SUPPLIERS||[]).find(x=>String(x.id)===String(batch.supplierId))?.name||'No supplier recorded';})()})):null]),h('div',{className:'form-actions'},[h('span',{className:'form-action-note'},'* Required.'),action('Record stock action',async()=>{const q=Number(f.quantity),checks=[['wf-type',f.type?'':'Select an action.'],['wf-batchId',f.batchId?'':'Select a batch.'],['wf-quantity',Number.isInteger(q)&&q>0?'':'Enter a whole quantity above zero.'],['wf-destination',f.type==='Transfer'&&!String(f.destination||'').trim()?'Destination is required for Transfer.':''],['wf-reason',String(f.reason||'').trim()?'':'Reason is required.']];markFields(checks);if(checks.some(c=>c[1])){this.toast('Complete the highlighted fields.','error');return;}if(!await this.requestConfirmation('Record this physical stock removal?'))return;const key=this.state.workflowKey||crypto.randomUUID();this.setState({workflowKey:key});this.saveInventoryWorkflow('events',{requestKey:key,type:f.type,batchId:Number(f.batchId),quantity:Number(f.quantity),reason:f.reason||'',destination:f.type==='Transfer'?f.destination:null});},'kita-button primary-button')])])]),
      recall?this.groupedBatchTables('recall-stock',visibleRecallBatches,['Product Name','Supplier reference','On hand','Unit','Expiration Date','Status','Actions'],b=>tr([
        td(b.name),td(supplierLotLabel(b.lotNumber)),td(b.stockOnHand??b.quantityRemaining),td(b.stockUnit),td(b.expiryDate||'No expiration'),td(b.recalled?'Recalled':b.eligibility||'Available'),
        td(btn(b.recalled?'Release recall':'Recall batch',async()=>{const reason=String(this.state.recallReason||'').trim();if(!reason){this.toast('Enter the recall reason first.','error');this.setState({viewingBatch:null},()=>markFields([['recallReason','Recall reason is required.']]));return;}if(!await this.requestConfirmation((b.recalled?'Release recall for ':'Recall ')+(b.batchNumber||b.id)+'? Physical stock is unchanged.'))return;await this.saveInventoryWorkflow('events',{requestKey:crypto.randomUUID(),type:b.recalled?'Release recall':'Recall',batchId:Number(b.id),quantity:Number(b.quantityRemaining||0),reason,destination:null});this.setState({recallReason:''});},b.recalled?'primary':'danger'))
      ],b.id),{dialogExtra:items=>this.buildBatchMovement(items)}):null,
      recall?null:this.recordTable('inventory-events-'+tab,['Reference','Date','Product Name','Batch','Type','Quantity Affected','Destination','Reason','Recorded By'],d.events.filter(e=>!['Recall','Release recall'].includes(e.type)).map(e=>tr([td('INV-'+e.id),td(e.created_at),td(e.name),td(e.batchNumber||'Batch #'+e.batchId),td(e.type),td(e.quantity),td(e.destination||'-'),td(e.reason),td(e.actor)],e.id)),{columnPicker:true,defaultHidden:['Destination']})]);
  }
  inventoryCondition=p=>p.stockCondition||(p.status!=='Active'?'Inactive':Number(p.stockOnHand??p.stock)===0?'Out of Stock':this.sellableStock(p)===0?'Unavailable':this.sellableStock(p)<=Number(p.minStock||0)?'Low Stock':'In Stock');
  openInventoryView=(view='products',productId)=>{
    const filters=productId?{productId:String(productId)}:view==='products'?{category:this.state.inventoryCategory||'',subcategoryId:this.state.inventorySubcategoryId||'',supplierId:this.state.inventorySupplierId||'',stockCondition:this.state.inventoryStockFilter||'',activeOnly:'1'}:{};
    this.setState({...(view==='batches'?{viewingBatch:null}:{}),inventoryHistoryOpen:true,inventoryView:view,inventoryFilters:filters,inventoryAppliedFilters:filters,inventoryHistory:null});
    if(view==='products')this.setTableView('inventory-products',{query:this.state.tableViews?.['inventory-balance']?.query||'',page:1});
    this.loadInventoryHistory(filters);
  };
  draftInventoryRequest=p=>{
    if(this.state.newReqCart?.length){this.toast('Finish or clear the current purchase request before starting another.','error');return;}
    const supplier=(this.state.data?.SUPPLIERS||[]).find(s=>String(s.id)===String(p.supplierId)&&s.status==='Active'&&!s.archivedAt);
    this.purchaseSubmissionKey=null;
    this.setState({screen:'mgrRequest',newReqSupplier:supplier?String(supplier.id):'',newReqCart:[{productId:p.id,name:this.productLabel(p),category:p.category,unit:p.stockUnit||p.unit,orderUnit:p.stockUnit||p.unit,qty:Math.max(1,Number(p.minStock||0)-this.sellableStock(p)),supplierId:supplier?.id}],purchaseNotes:'Replenishment request. Review quantity and supplier before submitting.'});
  };
  buildStockBalance(){
    const h=React.createElement,s=this.state,d=s.data,products=(s.productsLocal||d.PRODUCTS).filter(p=>p.status!=='Inactive'&&!p.archivedAt);
    const list=products.filter(p=>(!s.inventoryCategory||p.category===s.inventoryCategory)&&(!s.inventorySubcategoryId||String(p.subcategoryId)===String(s.inventorySubcategoryId))&&(!s.inventorySupplierId||String(p.supplierId)===String(s.inventorySupplierId)||(d.SUPPLIERS||[]).find(v=>String(v.id)===String(s.inventorySupplierId))?.products?.some(link=>String(link.productId)===String(p.id)))&&(!s.inventoryStockFilter||(s.inventoryStockFilter==='reorder'?this.isLowStock(p):this.inventoryCondition(p)==={in:'In Stock',out:'Out of Stock'}[s.inventoryStockFilter])));
    const selected=Object.values(s.invSelected||{}).filter(Boolean).length;
    const headers=['','Product ID','Product Name','Specification','Stock Unit','Qty on Hand','Reserved Qty','Available Qty','Minimum Stock','Stock Condition','Inventory Value','Category','Brand','Barcode','Suppliers','Expired Qty','Recalled Qty','Unavailable Qty','Availability Remarks','Unit Cost (₱)','Selling Price','Actions'];
    return h('div',{className:'inventory-workspace'},[
      h('div',{className:'purchase-filters'},[
        h('label',null,['Category',h('select',{value:s.inventoryCategory||'',onChange:e=>this.setState({inventoryCategory:e.target.value,inventorySubcategoryId:'',tableViews:{...s.tableViews,'inventory-balance':{...s.tableViews?.['inventory-balance'],page:1}}})},[h('option',{value:''},'All categories'),...d.CATEGORIES.filter(c=>c.status!=='Inactive'&&!c.archivedAt).map(c=>h('option',{key:c.name,value:c.name},c.name))])]),
        this.buildSubcategorySelect(s.inventoryCategory,s.inventorySubcategoryId,e=>{this.setState({inventorySubcategoryId:e.target.value});this.setTableView('inventory-balance',{page:1});},{includeInactive:true}),
        h('label',null,['Supplier',h('select',{'aria-label':'Inventory supplier',value:s.inventorySupplierId||'',onChange:e=>{this.setState({inventorySupplierId:e.target.value});this.setTableView('inventory-balance',{page:1});}},[h('option',{value:''},'All suppliers'),...(d.SUPPLIERS||[]).filter(v=>v.status==='Active'&&!v.archivedAt).map(v=>h('option',{key:v.id,value:v.id},v.name))])]),
        h('label',null,['Stock Filter',h('select',{value:s.inventoryStockFilter||'',onChange:e=>{this.setState({inventoryStockFilter:e.target.value});this.setTableView('inventory-balance',{page:1});}},[['','All Items'],['in','In Stock'],['reorder','Low Stock'],['out','Out of Stock']].map(([value,label])=>h('option',{value,key:value},label)))]),
        btn('Clear Filters',()=>{this.setState({inventoryCategory:'',inventorySubcategoryId:'',inventorySupplierId:'',inventoryStockFilter:''});this.setTableView('inventory-balance',{page:1,query:''});}),
        btn('Refresh Balances',()=>this.refreshStockAvailability().catch(e=>this.toast(e.message,'error'))),
        selected?btn('Archive Selected ('+selected+')',this.moveInvSelectedToArchive,'danger'):null,
      ]),
      h('div',{className:'receiving-card-metrics'},[kpi('Items',list.length,'Matching products'),kpi('Low Stock Items',list.filter(p=>this.isLowStock(p)).length,'At or below minimum stock'),kpi('Unavailable Items',list.filter(p=>Number(p.unavailableStock||0)>0).length,'Cannot be sold'),kpi('Inventory Value',peso(list.reduce((n,p)=>n+Number(p.inventoryValue||0),0)),'At batch costs; may include estimates')]),
      this.recordTable('inventory-balance',headers,list.map(p=>tr([
        td(h('input',{type:'checkbox','aria-label':'Select '+p.name,checked:!!s.invSelected?.[p.id],onChange:this.toggleInvSelect(p.id)})),td(p.id),td(h('span',{className:'inventory-item-name'},this.productLabel(p))),td([p.size?Number(p.size):null,p.sizeUnit].filter(Boolean).join(' ')||'—'),td(p.stockUnit||p.unit||'Not set'),td(p.stockOnHand??p.stock),td(p.reservedStock||0),td(this.sellableStock(p)),td(p.minStock||0),td(React.createElement('span',{className:this.inventoryCondition(p).toLowerCase()==='out of stock'?'stock-condition-out':''},badge(this.inventoryCondition(p)))),td(peso(p.inventoryValue||0)),td(p.category),td((d.BRANDS||[]).find(b=>String(b.id)===String(p.brandId))?.name||'—'),td(p.barcode||'—'),td(this.productSupplierNames(p)),td(p.expiredStock||0),td(p.recalledStock||0),td(p.unavailableStock||0),td((p.exclusionReasons||[]).join('; ')||'Available for sale'),td(peso(p.unitPrice)),td(peso(p.price)),
        td(h('div',{className:'inventory-row-actions'},[btn('View',()=>this.setState({viewStockProductId:p.id}))]))
      ],p.id)),{columnPicker:true,defaultHidden:['Specification','Reserved Qty','Minimum Stock','Inventory Value','Category','Brand','Barcode','Suppliers','Expired Qty','Recalled Qty','Unavailable Qty','Availability Remarks','Unit Cost (₱)','Selling Price'],toolbarActions:btn('Export / Print',()=>this.openInventoryView('products'))}),
      this.buildStockProductDialog(list.find(p=>p.id===s.viewStockProductId)),
      this.buildEditProductDialog(),
      h('p',{className:'inventory-help'},s.stockCheckedAt?'Balances checked '+new Date(s.stockCheckedAt).toLocaleString()+'.':'Refresh to load current stock.')
    ]);
  }
  buildInventoryTabBar(tabs,active,extra){
    const h=React.createElement,style=on=>({padding:"8px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:on?COLORS.brand:"#fff",color:on?"#fff":COLORS.text,border:"1px solid "+(on?COLORS.brand:COLORS.border)});
    return h("div",{style:{display:"flex",gap:6,marginBottom:14,flexWrap:"wrap"}},[...tabs.map(([k,l])=>h("button",{key:k,onClick:this.setInvTab(k),style:style(active===k)},l)),extra?h("button",{key:"current",type:"button",style:style(true),"aria-current":"page"},extra):null]);
  }
  buildMgrInventory(){
    if(this.state.inventoryHistoryOpen)return this.buildInventoryHistory();
    const {data,invTab,adjustmentsLocal}=this.state; if(!data) return null;
    const tabs=[["table","Stock Balance"],["adjustments","Stock Adjustments"],["writeoffs","Stock Issues / Returns"],["recall","Batch Recall"],["reconciliation","Stock Count"],["expiry","Expiry Monitoring"],["categories","Product List"],["unregistered","Unregistered Items"],["ledger","Inventory Ledger"]];
    let body;
    if(invTab==="adjustments"){
      const {newAdjForm}=this.state;
      const formReady=true;
      body=React.createElement("div",null,[
        card([
          React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},"New Inventory Adjustment"),
          React.createElement("div",{key:"step2",style:{opacity:1,pointerEvents:"auto"}},[
            React.createElement("div",{key:"l",style:{fontSize:12,fontWeight:700,color:COLORS.textSoft,marginBottom:8}},"— Adjustment Details"),
            React.createElement("div",{key:"grid",style:{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:10,marginBottom:10}},[
              React.createElement("select",{key:"p","data-field":"adjProduct","aria-label":"Product *",value:newAdjForm.productId,onChange:this.setNewAdjField("productId"),style:{padding:8,border:"1px solid "+COLORS.border,borderRadius:7}},[React.createElement("option",{key:"-",value:""},"Product…"),...data.PRODUCTS.filter(p=>p.status!=='Inactive'&&!p.archivedAt).map(p=>React.createElement("option",{key:p.id,value:p.id},this.productLabel(p)))]),
              React.createElement("select",{key:"direction",value:this.state.adjustmentType||"decrease",onChange:e=>this.setState({adjustmentType:e.target.value}),"aria-label":"Adjustment type",style:{padding:8,border:"1px solid "+COLORS.border,borderRadius:7}},[React.createElement("option",{key:"decrease",value:"decrease"},"Stock decrease")]),
              React.createElement("input",{key:"q","data-field":"adjQty",value:newAdjForm.qtyChange,onChange:this.setNewAdjField("qtyChange"),type:"number",min:1,step:1,placeholder:"Adjustment quantity *",style:{padding:8,border:"1px solid "+COLORS.border,borderRadius:7}}),
              React.createElement("select",{key:"r",value:newAdjForm.reason,onChange:this.setNewAdjField("reason"),style:{padding:8,border:"1px solid "+COLORS.border,borderRadius:7}},["Shrinkage","Damaged","Lost","Expired","Count correction"].map(o=>React.createElement("option",{key:o},o))),
            ]),
            React.createElement("textarea",{key:"c","data-field":"adjComment",value:newAdjForm.comment,onChange:this.setNewAdjField("comment"),placeholder:"Comment *",style:{width:"100%",padding:8,border:"1px solid "+COLORS.border,borderRadius:7,minHeight:50,marginBottom:10}}),
            btn("Submit Adjustment",this.submitAdjustment,"primary"),
          ]),
        ],{marginBottom:16}),
        this.recordTable("adjustments",["Reference No.","Product Name","Quantity Change","Reason","Remarks","Status"],adjustmentsLocal.map((a,i)=>{ const p=data.PRODUCTS.find(pp=>pp.id===a.productId);
          return tr([td(a.id,{fontFamily:"'JetBrains Mono',monospace"}),td(p?this.productLabel(p):"—"),td(a.qtyChange,{color:COLORS.red,fontWeight:700}),td(a.reason),td([a.comment,a.remarks].filter(Boolean).join(' · '),{fontSize:12,color:COLORS.textSoft}),td(badge(a.status))],i); })),
      ]);
    } else if(['writeoffs','recall','reconciliation','expiry'].includes(invTab)){
      body=this.buildInventoryWorkflows(invTab);
    } else if(invTab==="unregistered"){
      const pending=data.PRODUCTS.filter(p=>p.barcodeStatus==='Pending receiving');
      body=React.createElement('div',null,[
        React.createElement('p',{className:'inventory-help'},'Received items stay unavailable at checkout until their barcode is registered. Every unit has its own unique barcode: 20 units received means 20 barcodes to register.'),
        this.recordTable('unregistered-products',['Product ID','Item Name','Received Stock','Receiving No.','Units Registered','Actions'],pending.map(p=>{
          const receipt=(data.RECEIVING_RECORDS||[]).find(r=>(r.lines||[]).some(l=>Number(l.productId)===Number(p.id)&&Number(l.deliveredQty)>0));
          return tr([td(p.id),td(this.productLabel(p)),td(Number(p.stockOnHand??p.stock??0)+' '+(p.stockUnit||p.unit||'')),td(receipt?.id||'Awaiting receipt'),td(receipt?(()=>{const u=this.unitProgress(p.id,receipt.id);return u.registered+' / '+u.expected;})():'—'),td(receipt?btn('Register Barcode',()=>this.openBarcodePopup(p.id,receipt.id),'primary'):'Receive item first')],p.id);
        })),
        this.state.barcodePopup?this.buildBarcodePopup():null,
      ]);
    } else if(invTab==="categories"){
      // Selling prices are declared when the item's barcodes are registered and are per batch. Manager and admin can change one batch at a time. Oldest batch first.
      const canPrice=['manager','admin'].includes(this.state.role);
      const list=(this.state.productsLocal||data.PRODUCTS).filter(p=>p.status!=="Inactive"&&!p.archivedAt&&this.sellableStock(p)>0);
      const batchesOf=id=>(data.PRODUCT_BATCHES||[]).filter(b=>Number(b.productId)===Number(id));
      const rows=[];
      // Batch numbers are each product's own sequence (oldest first), so "Batch 2" lists the second batch of every product that has one.
      const batchCount=Math.max(0,...list.map(p=>batchesOf(p.id).length));
      const batchFilter=Number(this.state.productListBatch||0)<=batchCount?Number(this.state.productListBatch||0):0;
      list.forEach(p=>{
        const batches=batchesOf(p.id);
        if(batchFilter&&!batches[batchFilter-1])return;
        if(!batches.length){rows.push(tr([td(p.id),td(this.productLabel(p)),td('—'),td(p.category||"—"),td(p.stockUnit||p.unit||"Not set"),td(this.sellableStock(p)),td(Number(p.productPrice??p.price)>0?peso(p.productPrice??p.price):'Price not set'),...(canPrice?[td('—')]:[])],'p'+p.id));return;}
        batches.forEach((b,i)=>{
          if(batchFilter&&i!==batchFilter-1)return;
          const price=b.sellingPrice!=null?Number(b.sellingPrice):Number(b.productPrice);
          rows.push(tr([td(p.id),td(this.productLabel(p)),td('Batch '+(i+1)+(b.receivedDate?' · received '+String(b.receivedDate).slice(0,10):'')),td(p.category||"—"),td(p.stockUnit||p.unit||"Not set"),
            td(Number(b.quantityRemaining)),td(price>0?peso(price):'Price not set'),...(canPrice?[td(btn('Edit Price',()=>this.setState({batchPrice:{id:b.id,product:this.productLabel(p),batch:'Batch '+(i+1),received:b.receivedDate,qty:Number(b.quantityRemaining),cost:b.unitCost,current:price,value:'',reason:'',error:''}}),'primary'))]:[])],'b'+b.id));
        });
      });
      body=React.createElement('div',null,[
        React.createElement('div',{key:'filter',className:'purchase-filters'},React.createElement('label',null,['Batch',React.createElement('select',{'aria-label':'Filter by batch',value:String(batchFilter||''),onChange:e=>{this.setState({productListBatch:e.target.value});this.setTableView('inventory-products-list',{page:1});}},[React.createElement('option',{key:'all',value:''},'All batches'),...Array.from({length:batchCount},(_,i)=>React.createElement('option',{key:i+1,value:String(i+1)},'Batch '+(i+1)))])])),
        React.createElement('div',{key:'table'},this.recordTable("inventory-products-list",["Product ID","Product Name","Batch","Category","Stock Unit","Stock Qty","Selling Price",...(canPrice?["Actions"]:[])],rows)),
      ]);
    } else {
      body=this.buildStockBalance();
    }
    return React.createElement("div",null,[
      React.createElement("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16,flexWrap:"wrap",gap:10}},[
        this.state.stockAvailabilityError?React.createElement("p",{role:"alert"},"Live stock update failed: "+this.state.stockAvailabilityError):null,
        moduleTitle("Inventory"),
      ]),
      this.buildInventoryTabBar(tabs,invTab),
      body, 
      this.buildMinimumStockDialog(),this.buildBatchPriceDialog(),this.state.priceEditOpen?this.buildPriceEditModal():null,
      this.state.addDamageOpen?this.buildAddDamageModal():null,
      this.state.categoryModalOpen?this.buildCategoryModal():null,
    ]);
  }
  saveBatchPrice=async()=>{
    const d=this.state.batchPrice;if(!d||this.batchPriceBusy)return;
    const price=Number(d.value),fail=error=>this.setState({batchPrice:{...this.state.batchPrice,error,saving:false}});
    if(!this.validAmount(d.value)||!(price>0))return fail('Enter a price above zero.');
    if(!String(d.reason).trim())return fail('Enter the reason for the change.');
    const below=Number(d.cost)>0&&price<Number(d.cost);
    if(below&&!d.confirmedBelowCost)return this.setState({batchPrice:{...d,confirmedBelowCost:true,error:'This price is below the unit cost of '+peso(d.cost)+'. Press Save again to keep it.'}});
    this.batchPriceBusy=true;this.setState({batchPrice:{...d,error:'',saving:true}});
    try{
      const result=await this.authPost('/api/inventory-batches/'+d.id+'/price',{sellingPrice:price,reason:String(d.reason).trim()},'PATCH');
      this.setState({batchPrice:null});this.toast(result.message);await this.reloadCatalog();
    }catch(e){fail(e.message);}finally{this.batchPriceBusy=false;}
  };
  buildBatchPriceDialog(){
    const h=React.createElement,d=this.state.batchPrice;if(!d)return null;
    const close=()=>this.setState({batchPrice:null});
    // Editing a field clears the below-cost confirmation, so a changed price is checked again.
    const set=key=>e=>this.setState({batchPrice:{...this.state.batchPrice,[key]:e.target.value,error:'',confirmedBelowCost:false}});
    return h('dialog',{key:'batch-price',className:'purchase-details-dialog batch-price-dialog','aria-labelledby':'batch-price-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('header',{className:'po-dialog-header'},[h('h2',{id:'batch-price-title'},'Edit Selling Price'),h('button',{type:'button',className:'kita-button',onClick:close},'Close')]),
      h('div',{className:'po-dialog-body'},[
        h('p',null,h('strong',null,d.product+' · '+d.batch)),
        this.purchaseSummary([['Received',d.received?this.purchaseDate(String(d.received).slice(0,10)):''],['Quantity left',String(d.qty)],['Unit cost',Number(d.cost)>0?peso(d.cost):''],['Current price',d.current>0?peso(d.current):'Price not set']]),
        h('label',{className:'field-group'},['New price *',h('input',{type:'number',min:'0.01',step:'0.01','aria-label':'New price',value:d.value,onChange:set('value')})]),
        h('label',{className:'field-group'},['Reason *',h('input',{type:'text',maxLength:500,'aria-label':'Reason for the price change',value:d.reason,onChange:set('reason')})]),
        h('p',{className:'inventory-help'},'Only this batch changes. Checkout sells the oldest batch first, so a newer batch uses its price once the older ones run out.'),
        d.error?h('p',{role:'alert',className:'batch-price-error'},d.error):null,
      ]),
      h('footer',{className:'dialog-actions'},[h('button',{type:'button',className:'kita-button',onClick:close},'Cancel'),h('button',{type:'button',className:'kita-button kita-button--primary',disabled:!!d.saving,style:{background:COLORS.brand,color:'#fff',border:'none'},onClick:this.saveBatchPrice},d.saving?'Saving...':'Save')]),
    ]);
  }
  countedProductLabel(line){const product=(this.state.data?.PRODUCTS||[]).find(p=>Number(p.id)===Number(line.productId));return product?this.productLabel(product):line.name;}
  buildStockProductDialog(p){
    if(!p)return null;
    const h=React.createElement,d=this.state.data||{},close=()=>this.setState({viewStockProductId:null}),act=run=>()=>{close();run();};
    const rows=[['Product ID',p.id],['Category',p.category||'—'],['Brand',(d.BRANDS||[]).find(b=>String(b.id)===String(p.brandId))?.name||'—'],['Barcode',p.barcode||'—'],['Suppliers',this.productSupplierNames(p)],['Stock Unit',p.stockUnit||p.unit||'Not set'],['Qty on Hand',p.stockOnHand??p.stock],['Reserved Qty',p.reservedStock||0],['Available Qty',this.sellableStock(p)],['Minimum Stock',p.minStock||0],['Stock Condition',this.inventoryCondition(p)],['Unit Cost',peso(p.unitPrice)],['Selling Price',Number(p.price)>0?peso(p.price):'Price not set'],['Inventory Value',peso(p.inventoryValue||0)]];
    return h('dialog',{key:'stock-view-'+p.id,className:'purchase-details-dialog','aria-label':'Product Details',ref:n=>{if(n&&!n.open)n.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('h2',{key:'title'},this.productLabel(p)),
      h('div',{key:'details'},table(['Field','Details'],rows.map(([label,value])=>tr([td(label),td(value)],label)))),
      h('footer',{key:'actions',className:'dialog-actions'},[btn('Edit',act(()=>this.editProductMaster(p))),btn('Minimum Stock',act(()=>this.setState({minimumStockProduct:p,minimumStockValue:String(p.minStock||0),minimumStockError:''}))),btn('Archive',act(()=>this.archiveAction('archive','products',[String(p.id)])),'danger'),btn('Close',close)])
    ]);
  }
  buildMinimumStockDialog(){
    const h=React.createElement,s=this.state,p=s.minimumStockProduct;if(!p)return null;
    const close=()=>{if(!this.minimumStockBusy)this.setState({minimumStockProduct:null,minimumStockError:''});};
    const save=async()=>{if(this.minimumStockBusy)return;const value=String(this.state.minimumStockValue??'');const invalid=!/^\d+$/.test(value)||Number(value)>2147483647;markFields([['minimumStock',invalid?'Enter a whole number of zero or more.':'']]);if(invalid){this.setState({minimumStockError:'Enter a whole number of zero or more.'});return;}if(!await this.requestConfirmation('Change the minimum stock to '+value+'?',{title:'Save Minimum Stock',confirmLabel:'Save'}))return;if(this.minimumStockBusy)return;this.minimumStockBusy=true;this.setState({minimumStockSaving:true});try{await this.authPost('/api/products/'+p.id+'/inventory-settings',{minStock:Number(value)},'PATCH');this.setState({minimumStockProduct:null});await this.reloadCatalog();this.toast('Minimum stock saved.');}catch(e){this.setState({minimumStockError:e.message});}finally{this.minimumStockBusy=false;this.setState({minimumStockSaving:false});}};
    return h('dialog',{className:'purchase-details-dialog','aria-label':'Minimum Stock',ref:n=>{if(n&&!n.open)n.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('h2',null,'Minimum Stock — '+p.name),h('label',null,['Minimum Stock ('+(p.stockUnit||p.unit||'units')+')',h('input',{autoFocus:true,'data-field':'minimumStock',type:'number',min:0,step:1,value:s.minimumStockValue,onChange:e=>this.setState({minimumStockValue:e.target.value})})]),
      h('p',null,'Set 0 if no minimum-stock threshold is needed.'),s.minimumStockError?h('p',{role:'alert'},s.minimumStockError):null,
      h('div',{className:'dialog-actions'},[h('button',{type:'button',disabled:!!s.minimumStockSaving,onClick:close},'Cancel'),h('button',{type:'button',className:'primary-button',disabled:!!s.minimumStockSaving,onClick:save},s.minimumStockSaving?'Saving...':'Save Changes')])
    ]);
  }
  buildPriceEditModal(){
    const {priceEditTarget,priceEditValue,priceEditReason,productsLocal}=this.state; const p=productsLocal.find(pp=>pp.id===priceEditTarget.productId);
    const fieldLabel={cost:"Unit Cost",unitPrice:"Unit Cost",price:"Selling Price"}[priceEditTarget.field];
    return React.createElement("div",{style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50}},
      React.createElement("div",{style:{width:360,maxWidth:'calc(100vw - 32px)',maxHeight:'calc(100dvh - 32px)',overflowY:'auto',background:"#fff",borderRadius:14,padding:20}},[
        React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:4}},"Edit "+fieldLabel),
        React.createElement("div",{key:"s",style:{fontSize:12,color:COLORS.textSoft,marginBottom:12}},p.name),
        React.createElement("input",{key:"v",type:"number","data-field":"priceValue","aria-label":"New price",value:priceEditValue,onChange:this.setPriceEditValue,style:{width:"100%",padding:9,border:"1px solid "+COLORS.border,borderRadius:8,marginBottom:8}}),
        React.createElement("textarea",{key:"r","data-field":"priceReason",value:priceEditReason,onChange:this.setPriceEditReason,placeholder:"Reason for change *",style:{width:"100%",padding:9,border:"1px solid "+COLORS.border,borderRadius:8,marginBottom:12,minHeight:50}}),
        React.createElement("div",{key:"a",style:{display:"flex",gap:8}},[React.createElement("button",{key:"c",onClick:this.closePriceEdit,style:{flex:1,padding:10,background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),React.createElement("button",{key:"s",onClick:this.savePriceEdit,style:{flex:1,padding:10,background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Save Changes")]),
      ]));
  }
  buildAddDamageModal(){
    const {addDamageForm,productsLocal,damagePickerOpen,damagePickerSearch}=this.state;
    const eligible=productsLocal.filter(p=>p.status==="Active"||p.status==="Sellable");
    const selected=eligible.find(p=>String(p.id)===String(addDamageForm.productId));
    const q=Math.max(1,parseInt(addDamageForm.qty,10)||1);
    const exceeds = selected && q>selected.stock;
    const search=damagePickerSearch.toLowerCase();
    const filtered=eligible.filter(p=>searchMatches(p.name+" "+p.category,search));
    return React.createElement("div",{style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:20}},
      React.createElement("div",{style:{width:480,maxWidth:"92vw",background:"#fff",borderRadius:16,padding:28,boxShadow:"0 20px 60px rgba(6,25,20,0.25)"}},[
        React.createElement("div",{key:"h",style:{display:"flex",alignItems:"center",gap:12,marginBottom:6}},[
          React.createElement("div",{key:"i",style:{width:40,height:40,borderRadius:10,background:COLORS.redBg,color:COLORS.red,display:"flex",alignItems:"center",justifyContent:"center",fontSize:19,flexShrink:0}},"⚠"),
          React.createElement("div",{key:"t",style:{fontSize:17,fontWeight:800}},"Log Damaged Stock"),
        ]),
        React.createElement("div",{key:"d",style:{fontSize:12,color:COLORS.textSoft,marginBottom:20,paddingLeft:52}},"Select the item and quantity affected — this will immediately deduct from sellable inventory and log to the Write-Off trail."),
        React.createElement("div",{key:"pickerWrap",style:{position:"relative",marginBottom:16}},[
          React.createElement("label",{key:"l",style:{fontSize:12,fontWeight:700,color:COLORS.textSoft,display:"block",marginBottom:6}},"Product Name"),
          React.createElement("div",{key:"btn",onClick:this.toggleDamagePicker,style:{padding:"11px 14px",border:"1px solid "+COLORS.border,borderRadius:9,cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center",background:"#fff"}},[
            React.createElement("span",{key:"v",style:{fontSize:14,color:selected?COLORS.text:COLORS.textMuted,fontWeight:selected?600:400}},selected?selected.name:"Select item…"),
            React.createElement("span",{key:"c",style:{color:COLORS.textMuted}},"▾"),
          ]),
          damagePickerOpen?React.createElement("div",{key:"panel",style:{position:"absolute",top:"100%",left:0,right:0,marginTop:6,background:"#fff",border:"1px solid "+COLORS.border,borderRadius:10,boxShadow:"0 12px 30px rgba(6,25,20,0.16)",zIndex:30,maxHeight:320,display:"flex",flexDirection:"column"}},[
            React.createElement("input",{key:"s",autoFocus:true,value:damagePickerSearch,onChange:this.setDamagePickerSearch,placeholder:"Search item or category…",style:{margin:10,padding:9,border:"1px solid "+COLORS.border,borderRadius:7,fontSize:13}}),
            React.createElement("div",{key:"rows",style:{overflowY:"auto",flex:1}},
              filtered.length===0?React.createElement("div",{style:{padding:16,textAlign:"center",fontSize:13,color:COLORS.textMuted}},"No items match."):
              filtered.map(p=>{ const low=p.stock<=p.minStock;
                return React.createElement("div",{key:p.id,onClick:this.selectDamageProduct(p.id),style:{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto auto",gap:10,alignItems:"center",padding:"9px 12px",cursor:"pointer",background:low?COLORS.redBg:"#fff",borderBottom:"1px solid #eef1f6"}},[
                  React.createElement("span",{key:"n",style:{fontSize:13,fontWeight:600,color:low?COLORS.red:COLORS.text}},(low?"⚠ ":"")+p.name),
                  React.createElement("span",{key:"c",style:{fontSize:11,fontWeight:700,color:COLORS.textMuted,background:"#f0f3f9",padding:"2px 8px",borderRadius:6}},p.category),
                  React.createElement("span",{key:"s",style:{fontSize:12,fontWeight:700,color:low?COLORS.red:COLORS.textSoft}},p.stock+" in stock"),
                ]);
              })),
          ]):null,
        ]),
        selected?React.createElement("div",{key:"summary",style:{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:10,padding:14,background:"#f8faff",border:"1px solid "+COLORS.border,borderRadius:10,marginBottom:16}},[
          ["Product Name",selected.name],["Category",selected.category],["Current Stock",selected.stock],["Unit",selected.unit],
        ].map(([l,v],i)=>React.createElement("div",{key:i},[React.createElement("div",{key:"l",style:{fontSize:10,fontWeight:700,color:COLORS.textMuted,marginBottom:2}},l),React.createElement("div",{key:"v",style:{fontSize:13,fontWeight:700}},v)]))):null,
        React.createElement("div",{key:"qtyWrap",style:{marginBottom:8}},[
          React.createElement("label",{key:"l",style:{fontSize:12,fontWeight:700,color:COLORS.textSoft,display:"block",marginBottom:6}},"Quantity Damaged"),
          React.createElement("div",{key:"stepper",style:{display:"flex",alignItems:"center",gap:10}},[
            React.createElement("button",{key:"m",onClick:this.stepDamageQty(-1),style:{width:36,height:36,borderRadius:8,border:"1px solid "+COLORS.border,background:"#fff",fontWeight:800,fontSize:16,cursor:"pointer"}},"−"),
            React.createElement("input",{key:"i",type:"number",min:1,value:addDamageForm.qty,onChange:this.setAddDamageField("qty"),style:{width:80,textAlign:"center",padding:9,border:"1px solid "+COLORS.border,borderRadius:8,fontSize:15,fontWeight:700}}),
            React.createElement("button",{key:"p",onClick:this.stepDamageQty(1),style:{width:36,height:36,borderRadius:8,border:"1px solid "+COLORS.border,background:"#fff",fontWeight:800,fontSize:16,cursor:"pointer"}},"+"),
          ]),
        ]),
        selected?React.createElement("div",{key:"preview",style:{fontSize:13,fontWeight:700,color:exceeds?COLORS.red:COLORS.textSoft,marginBottom:8}},`Current: ${selected.stock} → After Damage: ${exceeds?"—":selected.stock-q}`):null,
        exceeds?React.createElement("div",{key:"err",style:{fontSize:12,color:COLORS.red,background:COLORS.redBg,padding:"8px 10px",borderRadius:8,fontWeight:600,marginBottom:16}},`Cannot exceed current stock (${selected.stock}) — negative inventory is blocked.`):React.createElement("div",{key:"sp",style:{marginBottom:16}}),
        React.createElement("div",{key:"a",style:{display:"flex",gap:10}},[
          React.createElement("button",{key:"c",onClick:this.closeAddDamage,style:{flex:1,padding:12,background:"#f7f9fc",border:"none",borderRadius:9,fontWeight:700,cursor:"pointer",fontSize:14}},"Cancel"),
          React.createElement("button",{key:"s",onClick:this.confirmAddDamage,disabled:!selected||exceeds,style:{flex:1,padding:12,background:(!selected||exceeds)?"#f3c9c9":COLORS.red,color:"#fff",border:"none",borderRadius:9,fontWeight:800,cursor:(!selected||exceeds)?"not-allowed":"pointer",fontSize:14}},"Record Damaged Stock"),
        ]),
      ]));
  }
  buildMgrCategories(){
    const h=React.createElement,data=this.state.data||{},products=this.state.productsLocal||[];
    const categories=(this.state.categoriesLocal||[]).filter(c=>!c.archivedAt);
    const stockUnits=[...new Set([...(data.PRODUCT_UNITS||[]).filter(u=>u.kind==='stock').map(u=>u.name),...products.map(p=>p.stockUnit||p.unit),...PRODUCT_STOCK_UNITS].filter(Boolean))];
    const sizeDefaults=Object.values(PRODUCT_MEASUREMENT_UNITS).flatMap(group=>Object.entries(group));
    const sizeLabels=new Map(sizeDefaults);
    const sizeUnits=[...new Set([...(data.PRODUCT_UNITS||[]).filter(u=>u.kind==='size').map(u=>u.name),...products.map(p=>p.sizeUnit),...sizeLabels.keys()].filter(Boolean))];
    const tab=this.state.catTab||'Categories';
    const tabs=[
      ['Categories',categories.length,'+ Add Category',this.openCategoryModal],
      ['Subcategories',(data.SUBCATEGORIES||[]).length,'+ Add Subcategory',()=>this.setState({masterForm:{kind:'subcategories',name:'',category:'',status:'Active'}})],
      ['Brands',(data.BRANDS||[]).length,'+ Add Brand',()=>this.setState({masterForm:{kind:'brands',name:'',category:'',status:'Active'}})],
      ['Stock Units',stockUnits.length,'+ Add Stock Unit',()=>this.setState({regUnitDialog:'stock',regUnitDraft:'',regUnitError:''})],
      ['Size Units',sizeUnits.length,'+ Add Size Unit',()=>this.setState({regUnitDialog:'size',regUnitDraft:'',regUnitError:''})],
    ];
    const active=tabs.find(t=>t[0]===tab)||tabs[0];
    const content=active[0]==='Categories'?this.recordTable("categories",["Category","Classification","Products","Status","Actions"],categories.map(c=>tr([
        td(c.name),td(c.classification||"Not classified"),
        td(products.filter(p=>p.category===c.name).length),
        td(badge(c.status)),
        td(this.viewButton('category-'+c.name,c.name,[['Classification',c.classification||'Not classified'],['Products',products.filter(p=>p.category===c.name).length],['Status',c.status]],[[c.status==="Active"?"Deactivate":"Activate",async()=>{if(c.status==="Active"&&products.some(p=>p.category===c.name)){this.showNotice('This category has '+products.filter(p=>p.category===c.name).length+' product(s) and cannot be deactivated. Move or archive its products first.','Cannot Deactivate Category');return;}if(c.status==="Active"&&!await this.requestConfirmation('Deactivate category '+c.name+'?'))return;this.authPost("/api/categories/"+encodeURIComponent(c.name),{status:c.status==="Active"?"Inactive":"Active"},"PATCH").then(()=>this.reloadCatalog()).catch(e=>this.toast(e.message,"error"));},c.status==="Active"?'danger':undefined],["Edit Category",products.some(p=>p.category===c.name)?()=>this.showNotice('This category has '+products.filter(p=>p.category===c.name).length+' product(s) and cannot be edited. Move or archive its products first.','Cannot Edit Category'):this.editCategory(c),'primary']])),
      ],c.name))):active[0]==='Stock Units'?this.recordTable('category-stock-units',['Stock Unit'],stockUnits.map(unit=>tr([td(unit)],unit))):active[0]==='Size Units'?this.recordTable('category-size-units',['Size Unit'],sizeUnits.map(unit=>tr([td(sizeLabels.get(unit)||unit)],unit))):this.buildMasterTable(active[0]==='Brands'?'brands':'subcategories');
    return React.createElement("div",null,[
      moduleTitle("Categories, Subcategories, Brands & Units"),
      h('div',{key:'tabs',className:'inventory-view-tabs','aria-label':'Catalog lists'},tabs.map(t=>h('button',{key:t[0],type:'button',className:'kita-button kita-button--'+(t[0]===active[0]?'primary':'ghost'),'data-action-tone':t[0]===active[0]?'blue':'outline','aria-pressed':t[0]===active[0],onClick:()=>this.setState({catTab:t[0]})},t[0]+' ('+t[1]+')'))),
      h('div',{key:'bar',className:'cat-toolbar'},[
        btn(active[2],active[3],"primary"),
      ]),
      h('div',{key:'list',role:'tabpanel',className:'cat-panel'},content),
      this.state.masterForm?this.buildMasterModal():null,
      this.state.categoryModalOpen?this.buildCategoryModal():null,
      this.buildRegistrationUnitDialog(),
    ]);
  }
  saveMaster=async()=>{
    if(this.masterBusy)return;
    const f=this.state.masterForm;if(!f)return;
    const noCategory=!(f.category||'').trim(),noName=!String(f.name||'').trim();
    markFields([['masterCategory',noCategory?'Select a main category.':''],['masterName',noName?'Name is required.':'']]);
    if(noCategory){this.toast('Select a main category before saving.','error');return;}
    if(noName)return;
    if(!await this.requestConfirmation((f.id?'Save the changes to ':'Add ')+(f.kind==='brands'?'brand ':'subcategory ')+String(f.name||'').trim()+'?',{title:f.id?'Save Record':'Add Record',confirmLabel:f.id?'Save':'Add'}))return;
    if(this.masterBusy)return;
    this.masterBusy=true;
    try{await this.authPost('/api/product-master/'+f.kind+(f.id?'/'+f.id:''),{name:f.name,category:f.category,status:f.status,...(f.kind==='brands'?{subcategoryId:f.subcategoryId||null}:{})},f.id?'PATCH':'POST');await this.reloadCatalog();this.setState({masterForm:null});this.toast('Saved.');}
    catch(e){this.toast(e.message,'error');}finally{this.masterBusy=false;}
  };
  populateSubcategories=async()=>{
    if(this.subcategoryImportBusy)return;
    if(!await this.requestConfirmation('Add the standard subcategories to your list? Existing ones are kept.',{title:'Add Standard Subcategories',confirmLabel:'Add'}))return;
    if(this.subcategoryImportBusy)return;
    this.subcategoryImportBusy=true;
    this.setState({subcategoryImportMessage:'Adding standard subcategories...'});
    try{
      const result=await this.authPost('/api/product-master/subcategories/populate',{});
      this.setState({subcategoryImportMessage:result.added?result.message:'Standard subcategories are already present for matching categories.'});
      await this.reloadCatalog();
    }catch(error){this.setState({subcategoryImportMessage:error.message});}
    finally{this.subcategoryImportBusy=false;}
  };
  populateBrands=async()=>{
    if(this.brandImportBusy)return;
    if(!await this.requestConfirmation('Add the standard brands to your list? Existing ones are kept.',{title:'Add Standard Brands',confirmLabel:'Add'}))return;
    if(this.brandImportBusy)return;
    this.brandImportBusy=true;
    this.setState({brandImportMessage:'Adding standard brands...'});
    try{
      const result=await this.authPost('/api/product-master/brands/populate',{});
      this.setState({brandImportMessage:result.added?result.message:'Standard brands are already present.'});
      await this.reloadCatalog();
    }catch(error){this.setState({brandImportMessage:error.message});}
    finally{this.brandImportBusy=false;}
  };
  buildMasterTable(kind){
    const h=React.createElement,data=this.state.data;
    const stockedCount=r=>(data.PRODUCTS||[]).filter(p=>String(p[kind==='brands'?'brandId':'subcategoryId'])===String(r.id)&&Number(p.stock)>0).length;
    const stocked=r=>stockedCount(r)>0;
    const lockMessage=(r,verb)=>'This '+(kind==='brands'?'brand':'subcategory')+' has '+stockedCount(r)+' product(s) with stock and cannot be '+verb+'. Sell or adjust the stock first.';
    return this.recordTable(kind,['Main Category',...(kind==='brands'?['Subcategory']:[]),'Name','Status','Actions'],[...(data[kind.toUpperCase()]||[])].sort((a,b)=>(a.category?0:1)-(b.category?0:1)||String(a.category||'').localeCompare(String(b.category||''))||String(a.name).localeCompare(String(b.name))).map(r=>tr([td(r.category||'Not assigned'),...(kind==='brands'?[td((data.SUBCATEGORIES||[]).find(c=>String(c.id)===String(r.subcategoryId))?.name||'None')]:[]),td(r.name),td(badge(r.status)),td(this.viewButton(kind+'-'+r.id,r.name,[['Main Category',r.category||'Not assigned'],...(kind==='brands'?[['Subcategory',(data.SUBCATEGORIES||[]).find(c=>String(c.id)===String(r.subcategoryId))?.name||'None']]:[]),['Status',r.status]],[[r.status==='Active'?'Deactivate':'Activate',async()=>{if(r.status==='Active'&&stocked(r)){this.showNotice(lockMessage(r,'deactivated'),'Cannot Deactivate '+(kind==='brands'?'Brand':'Subcategory'));return;}if(r.status==='Active'&&!await this.requestConfirmation('Deactivate '+r.name+'?'))return;try{await this.authPost('/api/product-master/'+kind+'/'+r.id,{...r,status:r.status==='Active'?'Inactive':'Active'},'PATCH');await this.reloadCatalog();}catch(e){this.toast(e.message,'error');}},r.status==='Active'?'danger':undefined],[kind==='brands'?'Edit Brand':'Edit Subcategory',stocked(r)?()=>this.showNotice(lockMessage(r,'edited'),'Cannot Edit '+(kind==='brands'?'Brand':'Subcategory')):()=>this.setState({masterForm:{...r,kind}}),'primary']]))],r.id)));
  }
  closeMasterModal=()=>{if(!this.masterBusy)this.setState({masterForm:null});};
  buildMasterModal(){
    const h=React.createElement,f=this.state.masterForm;
    if(!f)return null;
    const isSub=f.kind==='subcategories',label=isSub?'Subcategory':'Brand',needsCategory=!f.category;
    return h('div',{key:'master-overlay',style:{position:'fixed',inset:0,background:'rgba(15,31,74,0.38)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50,padding:16},onKeyDown:e=>{if(e.key==='Escape'){e.stopPropagation();this.closeMasterModal();}}},
      h('div',{role:'dialog','aria-modal':true,'aria-labelledby':'master-dialog-title',className:'category-dialog',style:{width:460,maxWidth:'100%',maxHeight:'90vh',overflowY:'auto',background:'#fff',padding:24}},[
        h('h2',{id:'master-dialog-title',className:'panel-title'},(f.id?'Edit ':'Add ')+label),
        h('div',{className:'field-group'},[
          h('label',{htmlFor:'master-category'},'Main Category *'),
          h('select',{id:'master-category','data-field':'masterCategory',autoFocus:needsCategory,required:true,'aria-label':'Main Category',value:f.category,onChange:e=>this.setState({masterForm:{...f,category:e.target.value,subcategoryId:''}})},[
            h('option',{value:''},'Select main category'),...this.state.data.CATEGORIES.filter(c=>c.status==='Active').map(c=>h('option',{value:c.name,key:c.name},c.name))
          ]),
          needsCategory?h('p',{role:'status'},'Choose the main category this '+label.toLowerCase()+' belongs to first.'):null
        ]),
        !isSub&&!needsCategory?h('div',{className:'field-group'},[
          h('label',{htmlFor:'master-subcategory'},'Subcategory (Optional)'),
          h('select',{id:'master-subcategory',value:f.subcategoryId||'',onChange:e=>this.setState({masterForm:{...f,subcategoryId:e.target.value}})},[h('option',{value:''},'No subcategory'),...this.subcategoriesFor(f.category).map(c=>h('option',{key:c.id,value:c.id},c.name))])
        ]):null,
        !needsCategory?h('div',{className:'field-group'},[
          h('label',{htmlFor:'master-name'},label+' Name *'),
          h('input',{id:'master-name','data-field':'masterName',autoFocus:true,required:true,value:f.name,maxLength:100,onChange:e=>this.setState({masterForm:{...f,name:e.target.value}})})
        ]):null,
        h('div',{className:'dialog-actions'},[
          btn('Cancel',this.closeMasterModal),
          h('button',{type:'button',className:'kita-button kita-button--primary',style:{background:COLORS.brand,color:'#fff',border:'none'},onClick:this.saveMaster},f.id?'Save Changes':'Save '+label)
        ])
      ]));
  }
  loadInventoryHistory=async(filters=this.state.inventoryAppliedFilters||{})=>{
    const requestId=(this.inventoryLoadId||0)+1;this.inventoryLoadId=requestId;
    this.inventoryController?.abort();const controller=new AbortController();this.inventoryController=controller;
    this.setState({inventoryHistoryLoading:true,inventoryHistoryError:''});
    try{const query=new URLSearchParams(Object.entries(filters).filter(([,v])=>v));const r=await this.sessionFetch('/api/inventory-history?'+query,{headers:{Accept:'application/json'},signal:controller.signal});const body=await r.json();if(!r.ok)throw new Error(body.message||'Could not load inventory records.');if(this.inventoryLoadId===requestId)this.setState({inventoryHistory:body,inventoryLoadedFilters:{...filters}});}
    catch(e){if(this.inventoryLoadId===requestId)this.setState({inventoryHistoryError:e.message});}finally{if(this.inventoryLoadId===requestId)this.setState({inventoryHistoryLoading:false});}
  };
  setInventoryHistoryFilter=(key,value)=>{
    const filters={...(this.state.inventoryFilters||{}),[key]:value,...(key==='category'?{subcategoryId:'',brandId:'',productId:''}:['brandId','subcategoryId','supplierId'].includes(key)?{productId:''}:{})};
    this.setState({inventoryFilters:filters,inventoryAppliedFilters:filters});this.loadInventoryHistory(filters);
  };
  applyInventoryFilters=()=>{const filters={...(this.state.inventoryFilters||{})};this.setState({inventoryAppliedFilters:filters});this.loadInventoryHistory(filters);};
  inventorySchema=kind=>({
    products:[['Product ID','id'],['Product Name','name'],['Specification','specification'],['Barcode','barcode'],['Category','category'],['Brand','brand'],['Stock Unit','stockUnit'],['Qty on Hand','stockOnHand'],['Reserved Qty','reservedStock'],['Available Qty','sellableStock'],['Minimum Stock','minStock'],['Stock Condition','stockCondition'],['Inventory Value','inventoryValue'],['Valuation Basis','valuationBasis'],['Unavailable Qty','unavailableStock'],['Availability Remarks','exclusionReasons']],
    batches:[['Product ID','productId'],['Product Name','name'],['Batch No.','batchNumber'],['Delivery Date','receivedDate'],['Requested Date / Time','requestedAt'],['Received Date / Time','receivedAt'],['PO No.','poId'],['Receiving No.','receiptId'],['Supplier','supplier'],['Stock Unit','stockUnit'],['Qty Received','quantityReceived'],['Qty on Hand','stockOnHand'],['Available Qty','sellableQuantity'],['Unit Cost','unitCost'],['Inventory Value','inventoryValue'],['Expiry Date','expiryDate'],['Manufactured Date','manufacturedDate'],['Manufacturer','manufacturer'],['Availability Remarks','exclusionReasons'],['Recorded By','receivedBy'],['Source','sourceLabel']],
    movements:[['Posted At','created_at'],['Product ID','productId'],['Product Name','name'],['Transaction Type','transactionType'],['Reference No.','referenceId'],['PO No.','poId'],['Batch References','batchNumbers'],['Stock Unit','stockUnit'],['Qty Increase','quantityIn'],['Qty Decrease','quantityOut'],['Balance Before','quantityBefore'],['Balance After','quantityAfter'],['Recorded By','recordedBy'],['Remarks','remarks']]
  }[kind]||[]);
  inventoryRows=kind=>{
    const d=this.state.data||{},history=this.state.inventoryHistory;if(!history)return [];
    return (history[kind]||[]).map(row=>({...row,...(kind==='products'?{name:this.productLabel(row),brand:(d.BRANDS||[]).find(b=>String(b.id)===String(row.brandId))?.name||'',specification:[row.size,row.sizeUnit].filter(Boolean).join(' '),stockCondition:this.inventoryCondition(row)}:{}),...(kind==='batches'?{receivedDate:row.source==='legacy_opening'?'Opening balance (date unknown)':row.receivedDate,sourceLabel:({legacy_opening:'Opening balance (estimated cost)',purchase_receiving:'Purchase receipt',legacy_return:'Legacy customer return',count_surplus:'Stock count surplus'})[row.source]||String(row.source||'').replace(/_/g,' ')}:{}),exclusionReasons:(row.exclusionReasons||[]).join('; ')}));
  };
  inventoryExportData=kind=>{
    const schema=this.inventorySchema(kind),query=this.state.tableViews['inventory-'+kind]?.query||'';
    const rows=this.inventoryRows(kind).filter(row=>!query.trim()||searchMatches(schema.map(([,key])=>String(row[key]??'')).join(' '),query));
    return {schema,rows};
  };
  exportInventoryHistory=kind=>()=>{
    if(!this.state.inventoryHistory||this.state.inventoryHistoryLoading||this.state.inventoryHistoryError)return;
    const {schema,rows}=this.inventoryExportData(kind);
    const cell=value=>{let text=String(value??'');if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
    const csv=[schema.map(([label])=>label),...rows.map(row=>schema.map(([,key])=>row[key]))].map(row=>row.map(cell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8;'}));const link=document.createElement('a');link.href=url;link.download='kita-'+kind+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  printInventoryHistory=kind=>()=>{
    if(!this.state.inventoryHistory||this.state.inventoryHistoryLoading||this.state.inventoryHistoryError)return;
    const report=window.open('','_blank');if(!report){this.toast('Allow pop-ups to print this report.','error');return;}
    const {schema,rows}=this.inventoryExportData(kind),esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const title={products:'Stock Balance',batches:'Batch Records',movements:'Inventory Ledger'}[kind];
    const note=kind==='movements'?'Balances are unreserved book quantities. Payment reservations and releases change this balance without a physical receipt or issue.':'Current quantities and values reflect the latest loaded balances. Receipt-date filters do not reconstruct historical stock.';
    report.document.write('<!doctype html><html><head><title>KITA '+esc(title)+'</title><style>@page{size:landscape;margin:10mm}body{font:11px Arial;color:#172033}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccd4df;padding:5px;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}th{background:#eef3fa}h1{font-size:20px}@media print{button{display:none}}</style></head><body><button onclick="window.print()">Print Inventory Report</button><h1>KITA — '+esc(title)+'</h1><p>Prepared by: '+esc(this.state.authenticatedUser?.name||'Not recorded')+'</p><p>Checked '+esc(this.state.inventoryHistory.checkedAt)+' · '+rows.length+' records</p><p>'+esc(note)+'</p><p>Applied filters: '+esc(Object.entries(this.state.inventoryLoadedFilters||{}).filter(([,v])=>v).map(([key,value])=>(({from:'From',to:'To',productId:'Product ID',supplierId:'Supplier ID',brandId:'Brand ID',category:'Category',subcategoryId:'Item Group ID',lowStock:'Low stock items',movementType:'Transaction Type'})[key]||key)+': '+value).join('; ')||'All records')+'</p><table><thead><tr>'+schema.map(([label])=>'<th>'+esc(label)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+schema.map(([,key])=>'<td>'+esc(row[key])+'</td>').join('')+'</tr>').join('')+'</tbody></table></body></html>');report.document.close();report.opener=null;
  };
  buildInventoryHistory(embedded=false){
    const h=React.createElement,d=this.state.data,f=this.state.inventoryFilters||{},history=this.state.inventoryHistory,kind=this.state.inventoryView||'products';
    const titles={products:'Stock Balance',batches:'Batch Records',movements:'Inventory Ledger'};
    const field=(key,label,options)=>h('label',{key},[label,options?h('select',{value:f[key]||'',onChange:e=>this.setInventoryHistoryFilter(key,e.target.value)},[h('option',{value:''},'All'),...options.map(([value,text])=>h('option',{key:value,value},text))]):h('input',{type:'date',value:f[key]||'',onChange:e=>this.setInventoryHistoryFilter(key,e.target.value)})]);
    const schema=this.inventorySchema(kind),rows=this.inventoryRows(kind),busy=this.state.inventoryHistoryLoading,blocked=!history||busy||!!this.state.inventoryHistoryError;
    const item=f.productId?d.PRODUCTS.find(p=>String(p.id)===String(f.productId)):null,grouped=kind==='batches';
    const filterFields=[field('category','Category',d.CATEGORIES.map(c=>[c.name,c.name])),this.buildSubcategorySelect(f.category,f.subcategoryId,e=>this.setInventoryHistoryFilter('subcategoryId',e.target.value),{includeInactive:true}),field('brandId','Brand',this.brandFilterOptions(f.category)),field('productId','Product Name',d.PRODUCTS.filter(p=>(!f.category||p.category===f.category)&&(!f.subcategoryId||String(p.subcategoryId)===String(f.subcategoryId))&&(!f.brandId||String(p.brandId)===String(f.brandId))&&(kind==='batches'||!f.supplierId||String(p.supplierId)===String(f.supplierId))).map(c=>[c.id,c.name+' #'+c.id])),field('supplierId',kind==='batches'?'Receipt supplier':'Default item supplier',d.SUPPLIERS.map(c=>[c.id,c.name])),...(kind==='products'?[field('lowStock','Stock Filter',[['1','At or below minimum stock']])]:[field('from',kind==='movements'?'Posted from':'Receipt date from'),field('to',kind==='movements'?'Posted to':'Receipt date to')]),kind==='movements'?field('movementType','Transaction Type',Object.entries(history?.movementTypes||{})):null];
    const keyed=key=>filterFields.find(node=>node&&node.key===key);
    const primary=['productId','movementType','from','to','lowStock'],main=primary.map(keyed).filter(Boolean),more=filterFields.filter(node=>node&&!primary.includes(node.key));
    const actions=h('div',{key:'export',className:'inventory-export-actions'},[h('button',{key:'csv',type:'button',className:'kita-button',disabled:blocked,onClick:this.exportInventoryHistory(kind)},'Download CSV'),h('button',{key:'print',type:'button',className:'kita-button',disabled:blocked,onClick:this.printInventoryHistory(kind)},'Print Inventory Report')]);
    return h('div',{className:'inventory-workspace'},[
      !embedded?moduleTitle('Inventory'):null,
      !embedded?this.buildInventoryTabBar([["table","Stock Balance"],["adjustments","Stock Adjustments"],["writeoffs","Stock Issues / Returns"],["recall","Batch Recall"],["reconciliation","Stock Count"],["expiry","Expiry Monitoring"],["categories","Product List"],["unregistered","Unregistered Items"],["ledger","Inventory Ledger"]],kind==='movements'?'ledger':null,kind==='movements'?null:titles[kind]):null,
      embedded?sectionTitle(titles[kind]):null,
      item?h('p',{key:'item',className:'inventory-help'},item.name+' · Product ID '+item.id):null,
      h('div',{className:'purchase-filters'},[...main,h('button',{key:'clear',type:'button',className:'kita-button',onClick:()=>{this.setState({inventoryFilters:{},inventoryAppliedFilters:{}});this.loadInventoryHistory({});}},'Clear Filters'),h('button',{key:'refresh',type:'button',className:'kita-button',disabled:busy,onClick:this.applyInventoryFilters},busy?'Refreshing...':'Refresh')]),
      h('details',{key:'more',className:'inventory-columns inventory-more-filters'},[h('summary',null,'More Filters'),h('div',{className:'purchase-filters'},more)]),
      grouped?actions:null,
      kind==='movements'&&history?h('p',{className:'inventory-help'},'Showing '+history.movements.length+' of '+history.movementCount+' matching entries'+(history.movementCount>history.movementLimit?'. Limited to the latest '+history.movementLimit+'; narrow the date or item filters.':'.')):null,
      this.state.inventoryHistoryError?h('p',{role:'alert'},'Could not refresh inventory: '+this.state.inventoryHistoryError):null,
      history?(kind==='batches'?this.groupedBatchTables('inventory-batches',rows,schema.map(([label])=>label),row=>tr(schema.map(([,key])=>td(['unitCost','inventoryValue'].includes(key)?peso(row[key]):key==='poId'&&row[key]?h('a',{href:'/purchase-orders/'+encodeURIComponent(row[key])+'/report',target:'_blank',rel:'noopener'},row[key]):(['requestedAt','receivedAt'].includes(key)?(row[key]||'Not recorded'):row[key]??'—'))),row.id),{columnPicker:true,defaultHidden:kind==='products'?['Barcode','Category','Brand','Valuation Basis','Unavailable Qty','Availability Remarks']:kind==='batches'?['Manufactured Date','Manufacturer','Recorded By','Source']:['PO No.','Batch References']}):this.recordTable('inventory-'+kind,schema.map(([label])=>label),rows.map(row=>tr(schema.map(([,key])=>td(['unitCost','inventoryValue'].includes(key)?peso(row[key]):key==='poId'&&row[key]?h('a',{href:'/purchase-orders/'+encodeURIComponent(row[key])+'/report',target:'_blank',rel:'noopener'},row[key]):(['requestedAt','receivedAt'].includes(key)?(row[key]||'Not recorded'):row[key]??'—'))),row.id)),{columnPicker:true,toolbarActions:actions,defaultHidden:kind==='products'?['Barcode','Category','Brand','Valuation Basis','Unavailable Qty','Availability Remarks']:kind==='batches'?['Manufactured Date','Manufacturer','Recorded By','Source']:['PO No.','Batch References']})):loadingStatus('Loading inventory records...'),
      history?h('p',{className:'inventory-help'},'Records checked '+new Date(history.checkedAt).toLocaleString()):null
    ]);
  }
  buildCategoryModal(){
    const h=React.createElement,{categoryForm:f,categoryError,categoryEditing}=this.state;
    const dialog=children=>h('div',{key:'category-setup-overlay',style:{position:'fixed',inset:0,background:'rgba(15,31,74,0.38)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:50,padding:16},onKeyDown:e=>{if(e.key==='Escape')this.closeCategoryModal();}},
      h('div',{key:'category-setup-dialog',role:'dialog','aria-modal':true,'aria-labelledby':'category-dialog-title',className:'category-dialog',style:{width:460,maxWidth:'100%',maxHeight:'90vh',overflowY:'auto',background:'#fff',padding:24}},[
        h('h2',{key:'title',id:'category-dialog-title',className:'panel-title'},categoryEditing?'Edit category':'Add category'),
        h('div',{key:'fields'},children)
      ]));
    return dialog([
        null,
        h("div",{key:"name",className:"field-group"},[
          h("label",{htmlFor:"category-name"},"Category Name *"),h("input",{id:"category-name","data-field":"categoryName",autoFocus:true,required:true,value:f.name,onChange:this.setCategoryField("name"),maxLength:100,placeholder:"e.g. Household supplies","aria-describedby":categoryError?"category-error":undefined}),
        ]),
        h("div",{key:"classification",className:"field-group"},[
          h("label",{htmlFor:"category-classification"},"Classification *"),h("select",{id:"category-classification","data-field":"categoryClass",required:true,value:f.classification||"",onChange:this.setCategoryField("classification"),"aria-describedby":categoryError?"category-error":undefined},[h("option",{key:"empty",value:""},"Select classification"),...["Perishable","Non-Perishable"].map(value=>h("option",{key:value,value},value))]),
        ]),
        categoryError?h("div",{key:"error",id:"category-error",role:"alert",className:"alert"},categoryError):null,
        h("div",{key:"actions",className:"dialog-actions"},[btn("Cancel",this.closeCategoryModal),btn(categoryEditing?"Save Changes":"Save Category",this.saveCategory,"primary")]),
      ]);
  }
  subcategoriesFor=(category,includeInactive=false)=>(this.state.data.SUBCATEGORIES||[]).filter(c=>c.category===category&&(includeInactive||c.status==='Active'));
  // Filter list: only the chosen category's brands, and the category is named when the same brand exists in more than one.
  brandFilterOptions(category){
    const all=this.state.data?.BRANDS||[],list=all.filter(b=>!category||!b.category||b.category===category);
    const counts=new Map();all.forEach(b=>{const k=String(b.name).trim().toLowerCase();counts.set(k,(counts.get(k)||0)+1);});
    return list.slice().sort((x,y)=>String(x.name).localeCompare(String(y.name))).map(b=>[b.id,b.name+(!category&&b.category&&counts.get(String(b.name).trim().toLowerCase())>1?' ('+b.category+')':'')]);
  }
  // Brands that belong to the chosen category (and subcategory). Older brands with no category stay available until they are assigned.
  brandsForRegistration(category,subcategoryId,selectedId){
    return (this.state.data?.BRANDS||[]).filter(b=>String(b.id)===String(selectedId||'')||(b.status==='Active'&&(!b.category||b.category===category)&&(!b.subcategoryId||!subcategoryId||String(b.subcategoryId)===String(subcategoryId)))).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  }
  buildSubcategorySelect(category,value,onChange,{registration=false,includeInactive=false}={}){
    const h=React.createElement,options=this.subcategoriesFor(category,includeInactive);
    const placeholder=!category?'Select category first':!options.length?'No subcategories':registration?'No subcategory (optional)':'All subcategories';
    return h(registration?'div':'label',{key:'subcategory',className:'field-group'},[registration?h('label',{htmlFor:'registration-subcategory'},'Subcategory (Optional)'):'Subcategory',h('select',{id:registration?'registration-subcategory':undefined,'data-field':registration?'regSubcategoryId':undefined,'aria-label':'Subcategory',value:value||'',onChange,disabled:!category||!options.length,required:false},[
      h('option',{key:'empty',value:''},placeholder),...options.map(c=>h('option',{key:c.id,value:c.id},c.name))
    ])]);
  }
  productLabel=p=>[p.name,p.variantLabel,(this.state.data?.BRANDS||[]).find(b=>String(b.id)===String(p.brandId))?.name,p.size?Number(p.size):null,p.sizeUnit].filter(Boolean).join(' ');
  editProductMaster=p=>this.setState({regEditDialog:true,regEditing:p.id,registrationNotice:null,registrationError:"",regParentId:p.parentId||'',regVariantLabel:p.variantLabel||'',regStockId:String(p.id),regProductName:p.name,regDescription:p.description||'',regManufacturer:p.manufacturer||'',regCategory:p.category,regBrandId:p.brandId||'',regSubcategoryId:p.subcategoryId||'',regSize:p.size||'',regSizeUnit:p.sizeUnit||'',regReorderLevel:p.minStock||0,regScannedBarcode:p.barcode||'',regSupplier:(this.state.data.SUPPLIERS.find(s=>s.id===p.supplierId)||{}).name||'',regStockUnit:p.stockUnit||p.unit,regPurchaseUnit:p.purchaseUnit||p.unit,regConversionFactor:p.conversionFactor||1,regUnitPrice:String(p.unitPrice??0),regRetailPrice:String(p.price??0),regStatus:p.status,regSaved:false,regBatch:'',regLot:'',regExpiry:'',regEditReason:''});
  blankRegistration(){return {regEditing:null,regParentId:"",regVariantLabel:"",registrationNotice:null,registrationError:"",regStockId:"",regProductName:"",regDescription:"",regManufacturer:"",regScannedBarcode:"",regSaved:false,regBatch:"",regLot:"",regExpiry:"",regUnitPrice:"",regRetailPrice:"",regCategory:"",regSupplier:"",regReorderLevel:0,regPurchaseUnit:"Piece",regStockUnit:"Piece",regNewStockUnit:"",regNewMeasurementUnit:"",regConversionFactor:"1",regStatus:"Active",regBrandId:"",regSubcategoryId:"",regSize:"",regSizeUnit:"",regEditReason:"",regUnitDialog:null};}
  closeEditProduct=()=>{if(!this.registrationBusy)this.setState({...this.blankRegistration(),regEditDialog:false,regUnitDialog:null});};
  buildEditProductDialog(){
    if(!this.state.regEditDialog)return null;
    const h=React.createElement;
    return h('dialog',{key:'edit-product',className:'purchase-details-dialog edit-product-dialog','aria-label':'Edit Product',ref:n=>{if(n&&!n.open)n.showModal();},onCancel:e=>{e.preventDefault();this.closeEditProduct();}},this.buildMgrRegistration());
  }
  buildRegistrationUnitDialog(){
    const h=React.createElement,s=this.state;if(!s.regUnitDialog)return null;
    const size=s.regUnitDialog==='size',label=size?'Size Unit':'Stock Unit',limit=size?20:40;
    const close=()=>this.setState({regUnitDialog:null,regUnitDraft:'',regUnitError:''});
    const save=async()=>{const unit=String(this.state.regUnitDraft||'').trim();if(!unit||unit.length>limit||/[\x00-\x1F\x7F]/.test(unit)){this.setState({regUnitError:'Enter a unit name up to '+limit+' characters.'});return;}if(this.unitSaving)return;this.unitSaving=true;try{await this.authPost('/api/product-units',{kind:size?'size':'stock',name:unit});await this.reloadCatalog();close();this.toast(label+' added.');}catch(error){this.setState({regUnitError:error.message});}finally{this.unitSaving=false;}};
    return h('dialog',{className:'purchase-details-dialog','aria-labelledby':'registration-unit-title',ref:n=>{if(n&&!n.open)n.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('header',{className:'dialog-actions'},[h('h2',{id:'registration-unit-title'},'Add '+label),h('button',{type:'button','aria-label':'Close add unit',onClick:close},'\u00d7')]),
      h('label',null,[label,h('input',{autoFocus:true,maxLength:limit,value:s.regUnitDraft||'',onChange:e=>this.setState({regUnitDraft:e.target.value,regUnitError:''}),onKeyDown:e=>{if(e.key==='Enter'){e.preventDefault();save();}}})]),
      s.regUnitError?h('p',{role:'alert'},s.regUnitError):null,
      h('div',{className:'dialog-actions'},[btn('Cancel',close),btn('Save '+label,save,'primary')])
    ]);
  }
  buildMgrRegistration(){
    const h=React.createElement,s=this.state,data=s.data;
    const products=s.productsLocal||data.PRODUCTS;
    const units=[...new Set([...PRODUCT_STOCK_UNITS,...(data.PRODUCT_UNITS||[]).filter(u=>u.kind==='stock').map(u=>u.name),...products.map(p=>p.stockUnit||p.unit),s.regStockUnit].filter(Boolean))];
    const standardMeasurements=Object.values(PRODUCT_MEASUREMENT_UNITS).flatMap(group=>Object.keys(group));
    const customMeasurements=[...new Set([...(data.PRODUCT_UNITS||[]).filter(u=>u.kind==='size').map(u=>u.name),...products.map(p=>p.sizeUnit),s.regSizeUnit].filter(unit=>unit&&!standardMeasurements.includes(unit)))];
    const measurement=h('div',{className:'field-group'},[
      h('label',{htmlFor:'registration-regSizeUnit'},['Size Unit',h('span',{className:'required-marker','aria-hidden':true},' *')]),
      h('select',{id:'registration-regSizeUnit','data-field':'regSizeUnit',required:true,'aria-required':true,value:s.regSizeUnit||'',onChange:this.setRegField('regSizeUnit')},[
        h('option',{value:''},'Select size unit'),
        ...Object.entries(PRODUCT_MEASUREMENT_UNITS).map(([group,values])=>h('optgroup',{key:group,label:group},Object.entries(values).map(([value,label])=>h('option',{key:value,value},label)))),
        ...customMeasurements.map(value=>h('option',{key:value,value},value)),
      ]),
    ]);
    const field=(key,label,options={})=>{
      options={...options,required:options.required??!options.readOnly};
      const id="registration-"+key,helpId=id+"-help";
      return h("div",{key,className:"field-group"},[
        h("label",{key:"label",htmlFor:id},[label,options.required?h("span",{className:"required-marker","aria-hidden":true}," *"):null]),
        h("input",{key:"input",id,"data-field":key,type:options.type||"text",value:s[key]??"",onChange:options.readOnly?undefined:this.setRegField(key),readOnly:!!options.readOnly,required:!!options.required,"aria-required":!!options.required,"aria-describedby":options.help?helpId:undefined,placeholder:options.placeholder||label,...(options.type==="number"?{min:0,step:options.step||"0.01"}:{}),...(key==="regProductName"?{list:"reg-product-options"}:{})}),
        options.help?h("small",{key:"help",id:helpId},options.help):null,
      ]);
    };
    const select=(key,label,values,required=true)=>h("div",{key,className:"field-group"},[
      h("label",{key:"label",htmlFor:"registration-"+key},[label,required?h("span",{className:"required-marker","aria-hidden":true}," *"):null]),
      h("select",{key:"input",id:"registration-"+key,"data-field":key,value:s[key],onChange:this.setRegField(key),required,"aria-required":required},[h("option",{key:"empty",value:""},"Select "+label.toLowerCase()),...values.map(value=>h("option",{key:value,value},["regSizeUnit","regStockUnit"].includes(key)?({mL:"mL (Milliliter)",Liter:"L (Liter)",g:"g (Gram)",kg:"kg (Kilogram)",Kg:"kg (Kilogram)",cm:"cm (Centimeter)",m:"m (Meter)"}[value]||value):value))]),
    ]);
    const group=(number,title,description,fields)=>h("fieldset",{className:"form-section",key:title},[
      h("legend",null,[h("span",{className:"section-number"},number),title]),null,h("div",{className:"form-grid"},fields),
    ]);
    return h("div",{className:"registration-page"},[
      s.regEditing?sectionTitle("Edit Product"):moduleTitle("Product Registration"),
      s.registrationFromPurchase?btn('Continue Purchase Order',this.continuePurchaseRegistration):null,
      (s.regEditing||s.regSaved||s.regStockUnit!=="Piece"||[s.regProductName,s.regDescription,s.regManufacturer,s.regCategory,s.regBrandId,s.regSubcategoryId,s.regSize,s.regSizeUnit].some(Boolean))&&!s.regEditDialog?h("div",{key:"actions",className:"page-toolbar"},[btn(s.regEditing?"New Product":"Clear Form",()=>this.setState(this.blankRegistration()))]):null,
      h('div',{id:'registration-feedback',className:'registration-feedback'},[s.registrationNotice?h('p',{role:s.registrationNotice.tone==='error'?'alert':'status',className:'registration-notice registration-notice--'+s.registrationNotice.tone},s.registrationNotice.message):null,
      s.regSaved?h("div",{key:"print",className:"kita-card registration-receipt"},[
        h("h2",{className:"panel-title"},s.regSavedEdit?"Changes Saved":"Registration Complete"),h("p",null,`Product ID: ${s.regSku} | Barcode assigned after receiving | Available stock: ${s.regRegisteredQty}`),
      ]):null,
      ]),
      h("datalist",{key:"names",id:"reg-product-options"},[...new Set(products.map(p=>p.name))].filter(name=>searchMatches(name,s.regProductName)).map(name=>h("option",{key:name,value:name}))),
      (s.registrationError||(!s.regSaved&&this.registrationDuplicate()))?h('p',{role:'alert',className:'alert'},s.registrationError||'This product already exists in inventory (Product ID '+this.registrationDuplicate().id+'). Use the existing product or choose a different brand or size.'):null,
      h("fieldset",{className:"form-section",key:"details"},[
        h("legend",null,"Product details"),
        h("div",{className:"form-grid"},[
          field("regProductName","Product name",{required:true,placeholder:"e.g. Organic Almond Milk 1L"}),
          select("regCategory","Category",data.CATEGORIES.filter(c=>c.status==="Active").map(c=>c.name),true),
          this.buildSubcategorySelect(s.regCategory,s.regSubcategoryId,this.setRegField("regSubcategoryId"),{registration:true}),
          h('div',{key:'brand',className:'field-group'},[h('label',{htmlFor:'registration-regBrandId'},['Brand',h('span',{className:'required-marker','aria-hidden':true},' *')]),h("select",{id:'registration-regBrandId',disabled:!s.regCategory,'data-field':'regBrandId',required:true,"aria-required":true,value:s.regBrandId||"",onChange:this.setRegField("regBrandId")},[h("option",{value:""},s.regCategory?"Select brand":"Select category first"),...this.brandsForRegistration(s.regCategory,s.regSubcategoryId,s.regBrandId).map(b=>h("option",{value:b.id,key:b.id},b.name))])]),
          field("regSize","Size",{type:"number",step:"0.001",placeholder:'e.g. 500'}),
          measurement,
          select("regStockUnit","Stock unit",units,true),
          s.regEditing?field("regRetailPrice","Selling price (₱)",{type:"number",required:false,help:Number(s.regRetailPrice)>0?"The price used at checkout.":"Not set yet. The item cannot be sold until it has a price."}):null,
          field("regManufacturer","Manufacturer (optional)",{required:false,placeholder:"e.g. Pure Harvest Ltd."}),
          field("regDescription","Description (optional)",{required:false,placeholder:"Describe the product"}),
          s.regParentId?field('regVariantLabel','Variant label',{required:true,help:'For example: Red, Vanilla or Family pack.'}):null,
          s.regEditing?field("regStockId","Product ID",{type:"number",step:1,readOnly:true}):null,
        ]),
      ]),
      s.regEditing?field("regEditReason","Reason for changes"):null,
      h("div",{key:"save",className:"form-actions"},[
        h("span",{className:"form-action-note"},"* Required. Set the selling price later in Inventory."),
        s.regEditDialog?h("button",{type:"button",className:"kita-button",disabled:!!s.registrationSaving,onClick:this.closeEditProduct},"Cancel"):null,
        h("button",{type:"button",className:"primary-button",disabled:!!s.registrationSaving,"aria-busy":!!s.registrationSaving,onClick:this.saveRegistration},s.registrationSaving?"Saving product...":s.regSaved?(s.regSavedEdit?"Changes saved":"Product registered"):s.regEditing?"Save Changes":"Save Product Registration"),
      ]),
    ]);
  }
  buildMgrCashiers(){ return this.buildAdmManagers(); }
  buildPromoPickerModal(){
    const {data,promoPickerSearch,promoPickerChecked}=this.state; const q=promoPickerSearch.toLowerCase();
    const nearExpiry=this.state.promoType==='Near-Expiry';
    const items=(nearExpiry?this.nearExpiryPromotionProducts():data.PRODUCTS).filter(p=>searchMatches(p.name,q));
    const count=Object.entries(promoPickerChecked).filter(([id,selected])=>selected&&this.canPickPromotionProduct(data.PRODUCTS.find(p=>String(p.id)===id))).length;
    return React.createElement("div",{style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:20}},
      React.createElement("div",{style:{width:520,maxWidth:"92vw",maxHeight:"78vh",background:"#fff",borderRadius:14,padding:20,display:"flex",flexDirection:"column",boxSizing:"border-box"}},[
        React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},nearExpiry?"Select Near-Expiry Products":"Select Item(s) for Promotion"),
        React.createElement("input",{key:"s",value:promoPickerSearch,onChange:this.setPromoPickerSearch,placeholder:"Search…",style:{padding:8,border:"1px solid "+COLORS.border,borderRadius:7,marginBottom:10}}),
        React.createElement("div",{key:"list",style:{flex:1,overflowY:"auto",border:"1px solid "+COLORS.border,borderRadius:8}},
          items.length?items.map(p=>React.createElement("label",{key:p.id,style:{display:"flex",alignItems:"center",gap:10,padding:"9px 12px",borderBottom:"1px solid #eef1f6",cursor:"pointer"}},[
            React.createElement("input",{key:"cb",type:"checkbox",disabled:!this.canPickPromotionProduct(p),checked:!!promoPickerChecked[p.id]&&this.canPickPromotionProduct(p),onChange:this.togglePromoPickerCheck(p.id)}),
            React.createElement("div",{key:"n",style:{flex:1,fontSize:13,fontWeight:600}},[p.name,nearExpiry?this.promotionExpiryDetails(p):null,this.promotionReason(p,this.state.promoType,this.promotionReferenceDate())?React.createElement('small',{className:'promotion-ineligible'},this.promotionReason(p,this.state.promoType,this.promotionReferenceDate())):null]),
            React.createElement("div",{key:"p",style:{fontSize:12,color:COLORS.textSoft}},peso(p.price)),
          ])):React.createElement("p",{role:"status",className:"record-empty"},nearExpiry?(q?"No near-expiry products match your search.":"No near-expiry products available."):"No products match your search.")),
        React.createElement("div",{key:"footer",style:{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:14}},[
          React.createElement("span",{key:"c",style:{fontSize:13,fontWeight:700,color:COLORS.brandDark}},count+" item(s) selected"),
          React.createElement("div",{key:"a",style:{display:"flex",gap:8}},[React.createElement("button",{key:"c",onClick:this.closePromoPicker,style:{padding:"9px 14px",background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),React.createElement("button",{key:"a",onClick:this.confirmPromoPicker,style:{padding:"9px 14px",background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Confirm Selection")]),
        ]),
      ]));
  }
  buildMgrSupplierProductPicker(){
    const {productsLocal,supMgrProductSearch,supMgrProductChecked}=this.state; const q=supMgrProductSearch.toLowerCase();
    const items=(productsLocal||[]).filter(p=>p.status!=="Inactive"&&searchMatches(this.productLabel(p),q));
    const count=Object.values(supMgrProductChecked).filter(Boolean).length;
    return React.createElement("div",{style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:20}},
      React.createElement("div",{style:{width:480,maxWidth:"92vw",maxHeight:"78vh",background:"#fff",borderRadius:14,padding:20,display:"flex",flexDirection:"column",boxSizing:"border-box"}},[
        React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:10}},"Add Products"),
        React.createElement("input",{key:"s",value:supMgrProductSearch,onChange:this.setSupMgrProductSearch,placeholder:"Search…",style:{padding:8,border:"1px solid "+COLORS.border,borderRadius:7,marginBottom:10}}),
        React.createElement("div",{key:"list",style:{flex:1,overflowY:"auto",border:"1px solid "+COLORS.border,borderRadius:8}},items.map(p=>React.createElement("label",{key:p.id,style:{display:"flex",alignItems:"center",gap:10,padding:"9px 12px",borderBottom:"1px solid #eef1f6",cursor:"pointer"}},[
          React.createElement("input",{key:"cb",type:"checkbox",checked:!!supMgrProductChecked[p.id],onChange:this.toggleSupMgrProductCheck(p.id)}),
          React.createElement("div",{key:"n",style:{flex:1,fontSize:13,fontWeight:600}},this.productLabel(p)),React.createElement("div",{key:"c",style:{fontSize:11,color:COLORS.textMuted}},p.category),
        ]))),
        React.createElement("div",{key:"footer",style:{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:14}},[
          React.createElement("span",{key:"c",style:{fontSize:13,fontWeight:700,color:COLORS.brandDark}},count+" selected"),
          React.createElement("div",{key:"a",style:{display:"flex",gap:8}},[React.createElement("button",{key:"c",onClick:this.closeSupMgrProductPicker,style:{padding:"9px 14px",background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),React.createElement("button",{key:"a",onClick:this.addSupMgrSelectedProducts,style:{padding:"9px 14px",background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Add Selected")]),
        ]),
      ]));
  }
  buildMgrSupplierModal(){
    const {supMgrForm}=this.state;
    const f=(label,field,type)=>React.createElement("div",{key:field},[React.createElement("label",{style:{fontSize:12,fontWeight:700,color:COLORS.textSoft}},label),React.createElement("input",{type:type||"text","data-field":"sup-"+field,value:supMgrForm[field],onChange:this.setSupMgrFormField(field),style:{width:"100%",padding:8,border:"1px solid "+COLORS.border,borderRadius:7,marginTop:4}})]);
    return React.createElement("div",{style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:20}},
      React.createElement("div",{style:{width:460,maxWidth:"92vw",background:"#fff",borderRadius:14,padding:20}},[
        React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:12}},supMgrForm.id==null?"Add Supplier":"Edit Supplier"),
        React.createElement("div",{key:"grid",style:{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:10,marginBottom:12}},[
          f("Supplier Name *","name"),f("Contact Person","contact"),f("Contact Number","phone"),f("Email (Optional)","email"),

          React.createElement("div",{key:"st"},[React.createElement("label",{style:{fontSize:12,fontWeight:700,color:COLORS.textSoft}},"Status"),
            React.createElement("select",{value:supMgrForm.status,onChange:this.setSupMgrFormField("status"),style:{width:"100%",padding:8,border:"1px solid "+COLORS.border,borderRadius:7,marginTop:4}},["Active","Inactive"].map(o=>React.createElement("option",{key:o},o)))]),
        ]),
        f("Address","address"),
        React.createElement("div",{key:"cats",style:{marginTop:10}},[React.createElement("label",{style:{fontSize:12,fontWeight:700,color:COLORS.textSoft}},"Categories sold"),React.createElement("div",{className:"supplier-category-grid",style:{marginTop:6,maxHeight:130}},this.activeCategoryNames().map(n=>React.createElement("label",{key:n,style:{display:"flex",gap:8,alignItems:"center",fontSize:13,border:"1px solid "+COLORS.border,borderRadius:8,padding:"7px 10px",background:"#fff",cursor:"pointer"}},[React.createElement("input",{type:"checkbox",checked:(supMgrForm.categories||[]).includes(n),onChange:this.toggleSupMgrFormCategory(n)}),n])))]),
        React.createElement("div",{key:"notes",style:{marginTop:10}},[React.createElement("label",{style:{fontSize:12,fontWeight:700,color:COLORS.textSoft}},"Notes / Remarks"),React.createElement("textarea",{value:supMgrForm.notes,onChange:this.setSupMgrFormField("notes"),placeholder:"e.g. delivers only on Tuesdays/Fridays",style:{width:"100%",padding:8,border:"1px solid "+COLORS.border,borderRadius:7,marginTop:4,minHeight:50}})]),
        React.createElement("div",{key:"a",style:{display:"flex",gap:8,marginTop:14}},[React.createElement("button",{key:"c",onClick:this.closeSupMgrModal,style:{flex:1,padding:10,background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),React.createElement("button",{key:"s",onClick:this.saveSupMgrForm,style:{flex:1,padding:10,background:COLORS.brand,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},supMgrForm.id==null?"Add Supplier":"Save Changes")]),
      ]));
  }
  buildMgrSupplier(){
    const {data,suppliersLocal,supMgrScreen,supMgrSearch,supMgrSelected,supMgrDetailId,supMgrDetailTab,supMgrModalOpen,supMgrProductPickerOpen,poLocal,purchaseOrdersLocal}=this.state;
    if(!suppliersLocal) return null;
    if(supMgrScreen==="detail"){
      const sp=suppliersLocal.find(s=>s.id===supMgrDetailId); if(!sp) return null;
      const tabs=[["products","Products"],["categories","Categories"],["history","Orders"],["balance","Balance"],["performance","Performance"],["movement","Stock Movement"]];
      let body;
      if(supMgrDetailTab==="products"){
        body=React.createElement("div",null,[
          btn("+ Add Product",this.openSupMgrProductPicker,"primary"),
          React.createElement("div",{style:{height:10}}),
          sp.products.length===0?card(React.createElement("div",{style:{padding:16,textAlign:"center",color:COLORS.textMuted,fontSize:13}},"No products linked yet.")):
          table(["Product Name","Category","Supplier Unit Cost (₱)","Remove"],sp.products.map((pr,i)=>{ const p=(data.PRODUCTS||[]).find(pp=>pp.id===pr.productId);
            return tr([td(p?this.productLabel(p):"—"),td(p?p.category:"—"),
              td(React.createElement("input",{type:"number",placeholder:"Not set","aria-label":"Supplier unit cost for "+(p?p.name:pr.productId),value:pr.costPrice??"",onChange:this.setSupMgrProductCost(sp.id,pr.productId),onBlur:this.saveSupMgrProductCosts(sp.id),style:{width:90,padding:6,border:"1px solid "+(!(Number(pr.costPrice)>0)?"#e0a030":COLORS.border),background:!(Number(pr.costPrice)>0)?"#fff8e6":"#fff",borderRadius:6}})),
              td(React.createElement("button",{onClick:this.removeSupMgrProduct(sp.id,pr.productId),style:{color:COLORS.red,background:"none",border:"none",fontWeight:700,cursor:"pointer"}},"✕"))],i); })),
        ]);
      } else if(supMgrDetailTab==="performance"){
        body=this.buildSupplierPerformance(sp.id);
      } else if(supMgrDetailTab==="categories"){
        body=this.buildSupplierCategories(sp.id);
      } else if(supMgrDetailTab==="movement"){
        body=this.buildSupplierMovement(sp.id);
      } else if(supMgrDetailTab==="balance"){
        body=this.buildSupplierAccounts(sp.id);
      } else {
        body=this.buildSupplierPerformance(sp.id,'orders');
      }
      return React.createElement("div",null,[
        React.createElement("div",{className:"page-toolbar"},[btn("← Back to Suppliers",this.goSupMgrList)]),
        card([
          React.createElement("div",{key:"h",style:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:10}},[
            React.createElement("div",{style:{fontWeight:800,fontSize:18}},sp.name),
            React.createElement("div",{style:{display:"flex",gap:8}},[badge(sp.status),btn("Edit Supplier",this.openSupMgrModal(sp))]),
          ]),
          React.createElement("div",{key:"grid",style:{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:12,fontSize:13}},[
            ["Contact",sp.contact],["Phone",sp.phone],["Email",sp.email||"—"],["Address",sp.address],["Notes",sp.notes||"—"],
          ].map(([l,v],i)=>React.createElement("div",{key:i},[React.createElement("div",{style:{fontSize:11,fontWeight:700,color:COLORS.textMuted}},l),React.createElement("div",{style:{marginTop:2}},v)]))),
        ],{marginBottom:16}),
        React.createElement("div",{className:"archive-tabs"},[...tabs.map(([k,l])=>React.createElement("button",{key:k,onClick:this.setSupMgrDetailTab(k),style:{padding:"8px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:supMgrDetailTab===k?COLORS.brand:"#fff",color:supMgrDetailTab===k?"#fff":COLORS.text,border:"1px solid "+(supMgrDetailTab===k?COLORS.brand:COLORS.border)}},l)),btn("Refresh",supMgrDetailTab==="balance"?this.loadSupplierAccounts:supMgrDetailTab==="movement"?()=>this.loadSupplierMovement(sp.id):()=>this.reloadPurchasing().catch(()=>{}))]),
        body,
        supMgrProductPickerOpen?this.buildMgrSupplierProductPicker():null,
        supMgrModalOpen?this.buildMgrSupplierModal():null,
      ]);
    }
    const list=suppliersLocal.filter(sp=>sp.status==="Active");
    const selCount=Object.values(supMgrSelected).filter(Boolean).length;
    return React.createElement("div",null,[
      React.createElement("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}},[moduleTitle("Supplier"),btn("+ Add Supplier",this.openSupMgrModal(null),"primary")]),
      React.createElement("div",{style:{display:"flex",gap:10,alignItems:"center",marginBottom:12}},[
        selCount>0?btn(`Move to Archive (${selCount})`,this.moveSupMgrSelectedToArchive,"danger"):null,
      ]),
      this.recordTable("suppliers",["","Supplier Name","Contact Person","Contact Number","Categories","Status","Product Count","Actions"],list.map(sp=>tr([
        td(React.createElement("input",{type:"checkbox",checked:!!supMgrSelected[sp.id],onChange:this.toggleSupMgrSelect(sp.id)})),
        td(sp.name,{fontWeight:600}),td(sp.contact),td(sp.phone),td(this.supplierCategoryNames(sp).join(", ")||"—"),td(badge(sp.status)),td(sp.products.length),
        td(btn('View',this.openSupMgrDetail(sp.id)))],sp.id))),
      supMgrModalOpen?this.buildMgrSupplierModal():null,
    ]);
  }
  // Admins use the manager's Suppliers screen.
  buildAdmSuppliers(){ return this.buildMgrSupplier(); }
  buildMgrPromotions(){
    const {data,promoSelectedItems,promoStartDate,promoEndDate,promoType,promoOccasionName,promoCategory,promoDiscountPct,promotionsLocal,promoPickerOpen}=this.state;
    if(!data||!promotionsLocal) return null;
    const pct=parseFloat(promoDiscountPct)||0;
    const selectedProducts = promoType==="Category-Wide" ? data.PRODUCTS.filter(p=>p.category===promoCategory) : promoSelectedItems.map(id=>data.PRODUCTS.find(p=>p.id===id)).filter(Boolean);
    const types=[
      ["Near-Expiry","Near-Expiry Clearance"],
      ["Seasonal","Seasonal/Event Promotion"],
      ["Slow-Moving","Slow-Moving Clearance"],
      ["Category-Wide","Category-Wide Promotion"],
    ];
    const today=this.state.data?.BUSINESS_DATE||new Date().toISOString().slice(0,10);
    const activeCount=promotionsLocal.filter(p=>this.promoStatus(p)==="Active").length;
    const itemsOnPromo=new Set(promotionsLocal.filter(p=>this.promoStatus(p)==="Active").flatMap(p=>p.productIds)).size;
    const durationDays = (promoStartDate&&promoEndDate) ? Math.round((new Date(promoEndDate)-new Date(promoStartDate))/86400000)+1 : null;
    const nearExpiry=this.nearExpiryPromotionProducts();
    const byProduct={}; data.SALES_LOG.forEach(t=>{ byProduct[t.productId]=(byProduct[t.productId]||0)+Number(t.amount); });
    const leastSales=Object.entries(byProduct).map(([id,rev])=>({p:data.PRODUCTS.find(p=>p.id===Number(id)),rev})).filter(x=>x.p).sort((a,b)=>a.rev-b.rev).slice(0,5);
    const h=React.createElement,sideTab=this.state.promoSideTab||'near';
    const section=(title,children,key)=>h("fieldset",{key,className:"promotion-section"},[h("legend",null,title),...[].concat(children)]);
    const fieldCls="promotion-field";
    const itemRows=selectedProducts.map(p=>{ const promoPrice=Number(p.price)*(1-pct/100); const belowCost=pct>0 && promoPrice<Number(p.unitPrice??p.cost);
      return h("div",{key:p.id,className:"promotion-item-row"},[
        h("div",{key:"n",className:"promotion-item-name"},[h("strong",null,p.name),promoType==="Near-Expiry"?this.promotionExpiryDetails(p):null]),
        h("div",{key:"p",className:"promotion-item-price"},[
          h("span",{key:"o",className:pct>0?"is-old":""},peso(p.price)),
          pct>0?h("span",{key:"a",className:"promotion-arrow"},"→"):null,
          pct>0?h("strong",{key:"n2",className:belowCost?"is-below-cost":"is-new"},peso(promoPrice)):null,
          belowCost?h("small",{key:"w",className:"is-below-cost"},"Below cost (min "+peso(p.unitPrice??p.cost)+")"):null,
        ]),
        promoType!=="Category-Wide"?h("button",{key:"x",type:"button",className:"promotion-remove","aria-label":"Remove "+p.name,onClick:this.removePromoSelectedItem(p.id)},"Remove"):null,
      ]);
    });
    const sideRows=sideTab==='near'
      ?nearExpiry.slice(0,5).map(p=>h("div",{key:p.id,className:"promotion-side-row"},[h("div",{key:"i"},[h("strong",null,p.name),this.promotionExpiryDetails(p)]),h("button",{key:"b",type:"button",className:"promotion-use-item",onClick:this.quickPromoFromNearExpiry(p.id)},"Use item")]))
      :leastSales.map(x=>h("div",{key:x.p.id,className:"promotion-side-row"},[h("div",{key:"i"},[h("strong",null,x.p.name),h("small",null,peso(x.rev)+" sold")]),h("button",{key:"b",type:"button",className:"promotion-use-item",onClick:this.quickPromoFromLeastSales(x.p.id)},"Use item")]));
    return h("div",null,[
      h("div",{key:"kpis",className:"dashboard-metrics promotion-metrics"},[
        kpi("Active Promotions",activeCount,"Running today"),
        kpi("Items Currently on Promo",itemsOnPromo,"Across active promotions"),
      ]),
      h("div",{key:"ptabs",className:"cash-tabs"},[["create","Create Promotion"],["all","All Promotions"]].map(([k,l])=>h("button",{key:k,type:"button","aria-pressed":(this.state.promoTab||"create")===k,className:"cash-tab"+((this.state.promoTab||"create")===k?" is-active":""),onClick:()=>this.setState({promoTab:k})},l))),
      (this.state.promoTab||"create")==="create"?h("div",{className:"promotion-layout"},[
        card([
          h("h2",{key:"t",className:"promotion-title"},"Create promotion"),
          section("Promotion type",[
            h("div",{key:"types",className:"promotion-types"},types.map(([k,l])=>h("button",{key:k,type:"button",onClick:this.setPromoType(k),"aria-pressed":promoType===k,className:"promotion-type"},l))),
            promoType==="Seasonal"?h("label",{key:"occ",className:"field-group promotion-field"},["Occasion name",h("input",{value:promoOccasionName,onChange:this.setPromoOccasionName,placeholder:"e.g. Christmas"})]):null,
          ],"type"),
          section(promoType==="Category-Wide"?"Category":"Items",[
            promoType!=="Category-Wide"
              ?h("button",{key:"b",type:"button","data-field":"promoItems",onClick:this.openPromoPicker,className:"kita-button kita-button--primary promotion-add"},promoSelectedItems.length?"Add or change items":"Add items")
              :h("label",{key:"c",className:"field-group promotion-field"},["Category",h("select",{"data-field":"promoCategory",value:promoCategory,onChange:this.setPromoCategory},[h("option",{key:"-",value:""},"Select category"),...data.CATEGORIES.filter(c=>c.status==="Active").map(c=>h("option",{key:c.name,value:c.name},c.name))])]),
            itemRows.length?h("div",{key:"list",className:"promotion-items"},itemRows):h("p",{key:"e",className:"promotion-hint"},promoType==="Category-Wide"?"Choose a category to apply the discount to all its products.":"No items added yet. You can also pick one from the list on the right."),
          ],"items"),
          section("Dates and discount",[
            h("div",{key:"g",className:"promotion-grid"},[
              h("label",{key:"s",className:"field-group promotion-field"},["Start date",h("input",{type:"date",min:today,"data-field":"promoStart",value:promoStartDate,onChange:this.setPromoStartDate})]),
              h("label",{key:"e",className:"field-group promotion-field"},["End date",h("input",{type:"date",min:promoStartDate||today,"data-field":"promoEnd",value:promoEndDate,onChange:this.setPromoEndDate})]),
              h("label",{key:"d",className:"field-group promotion-field"},["Discount (%)",h("input",{type:"number","data-field":"promoPct",value:promoDiscountPct,onChange:this.setPromoDiscountPct,placeholder:"e.g. 20"})]),
            ]),
            durationDays>0?h("p",{key:"dur",className:"promotion-hint"},"Runs for "+durationDays+" day"+(durationDays===1?"":"s")+"."):null,
          ],"dates"),
          h("div",{key:"save",className:"promotion-save"},btn("Save Promotion",this.savePromotion,"primary")),
        ],{padding:22}),
        card([
          h("div",{key:"tabs",className:"promotion-side-tabs",role:"tablist"},[["near","Near-expiry"],["least","Least sales"]].map(([k,l])=>h("button",{key:k,type:"button",role:"tab","aria-selected":sideTab===k,className:sideTab===k?"is-active":"",onClick:()=>this.setState({promoSideTab:k})},l))),
          sideRows.length?h("div",{key:"rows",className:"promotion-side-list"},sideRows):h("p",{key:"e",role:"status",className:"record-empty"},sideTab==='near'?"No near-expiry products available.":"No sales recorded yet."),
        ],{padding:18}),
      ]):null,
      (this.state.promoTab||"create")==="all"?card([React.createElement("div",{key:"t",style:{fontSize:18,fontWeight:800,marginBottom:14}},"All Promotions"),
        this.recordTable("promotions",["Item(s)","Type","Discount %","Promo Price","Date Range","Countdown","Status","Actions"],promotionsLocal.map((p,i)=>{
          const prods=p.productIds.map(id=>data.PRODUCTS.find(pp=>pp.id===id)).filter(Boolean);
          const status=this.promoStatus(p); const daysLeft=Math.round((new Date(p.endDate)-new Date(today))/86400000);
          return tr([td(prods.map(pp=>pp.name).join(", ")||p.category),td(p.type),td(p.discountPct+"%"),
            td(prods.length?prods.map(pp=>peso(pp.price*(1-p.discountPct/100))).join(", "):"—"),
            td(p.startDate+" → "+p.endDate),
            td(status==="Active"?React.createElement("span",{style:{fontSize:11,fontWeight:700,color:COLORS.purple,background:COLORS.purpleBg,padding:"3px 8px",borderRadius:6}},daysLeft===0?"Ends today":daysLeft+"d left"):"—"),
            td(badge(status)),
            td(this.viewButton('promo-'+p.id,p.name||p.type,[['Item(s)',prods.map(pp=>pp.name).join(", ")||p.category],['Type',p.type],['Discount %',p.discountPct+"%"],['Promo Price',prods.map(pp=>peso(pp.price*(1-p.discountPct/100))).join(", ")||"—"],['Date Range',p.startDate+" → "+p.endDate],['Status',status]],[status==="Expired"||status==="Ended"?['Copy',this.copyPromotion(p),'primary']:['End Promotion',this.endPromotion(p),'danger']]))
          ],p.id);
        })),
      ],{padding:22}):null,
      promoPickerOpen?this.buildPromoPickerModal():null,
    ]);
  }

  // ---- Admin screens ----
  buildAdmDashboard(){ return this.buildOperationsDashboard(false); }
  // Cashier ranking for the dashboard's sales period, from the cashier performance report.
  loadCashierRanking=async(range,force=false)=>{
    const [from,to=from]=String(range).split(' to ');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(from))return;
    if(!force&&this.cashierRankingRequested===range)return;
    this.cashierRankingRequested=range;
    this.setState({cashierRanking:{range,loading:true,rows:[]}});
    try{
      const response=await this.sessionFetch('/reports/data?'+new URLSearchParams({type:'cashier_performance',from,to}),{headers:{Accept:'application/json'},cache:'no-store'});
      const body=await response.json();if(!response.ok)throw new Error(body.message||'Could not load cashier performance.');
      if(this.cashierRankingRequested===range)this.setState({cashierRanking:{range,loading:false,rows:body.rows||[]}});
    }catch(error){if(this.cashierRankingRequested===range)this.setState({cashierRanking:{range,loading:false,rows:[],error:error.message}});}
  };
  buildCashierRanking(sales){
    const h=React.createElement,s=this.state,ranking=s.cashierRanking;
    if(!ranking||ranking.range!==sales.range){setTimeout(()=>this.loadCashierRanking(sales.range),0);}
    const current=ranking&&ranking.range===sales.range?ranking:{loading:true,rows:[]};
    const money=value=>peso(Number(value||0));
    const ordered=current.rows.slice().sort((a,b)=>Number(b.net)-Number(a.net)||Number(b.transactions)-Number(a.transactions)||String(a.cashier).localeCompare(String(b.cashier)));
    let place=0;const ranked=ordered.map((row,index)=>{const active=Number(row.transactions)>0;if(active&&(index===0||Number(ordered[index-1].net)!==Number(row.net)))place=index+1;return {...row,rank:active?place:null};});
    return card([
      h('div',{className:'dashboard-panel-heading'},[h('div',null,[h('h2',{className:'panel-title'},'Cashier Performance & Ranking')]),badge(dashboardRangeLabel(sales.range))]),
      current.error?h('p',{role:'alert'},current.error):null,
      current.loading?h('p',{role:'status',className:'record-empty'},'Loading cashier performance...'):ranked.length?table(['Rank','Cashier','Transactions','Net Sales','Average Sale','Voided'],ranked.map(row=>tr([td(row.rank?'#'+row.rank:'—'),td(row.cashier),td(row.transactions),td(money(row.net)),td(money(row.average)),td(row.voids)],row.cashier))):h('p',{role:'status',className:'record-empty'},'No cashiers yet.'),
      h('p',{className:'report-filter-hint'},'Ranked by net sales for the selected sales period. Cashiers with no sales are not ranked.')
    ]);
  }
  buildAdmPurchasedOrders(){ return this.buildPurchaseReview(); }
  buildAdmForwarded(){ return this.buildPurchaseStatusList(); }
  buildAdmDisapproved(){ return this.buildPurchaseStatusList(true); }
  buildArchive(){
    const {archiveTab,archiveChecked,productsLocal=[],categoriesLocal=[],suppliersLocal=[],archiveConfirmOpen}=this.state;
    const tabs=[["items","Items"],["categories","Categories"],["suppliers","Suppliers"]];
    const checkedCount=Object.values(archiveChecked).filter(Boolean).length;
    let rows, headers, keyOf;
    if(archiveTab==="items"){ const list=productsLocal.filter(p=>p.status==="Inactive"); headers=["","Product Name","Category","Archived On","Archived By"]; keyOf=p=>String(p.id);
      rows=list.map(p=>tr([td(React.createElement("input",{type:"checkbox",checked:!!archiveChecked[keyOf(p)],onChange:this.toggleArchiveCheck(keyOf(p))})),td(p.name),td(p.category),td(p.archivedAt||"—"),td(p.archivedBy||"—")],p.id)); }
    else if(archiveTab==="categories"){ const list=categoriesLocal.filter(c=>c.status==="Inactive"); headers=["","Category","Archived On","Archived By"]; keyOf=c=>c.name;
      rows=list.map(c=>tr([td(React.createElement("input",{type:"checkbox",checked:!!archiveChecked[keyOf(c)],onChange:this.toggleArchiveCheck(keyOf(c))})),td(c.name),td(c.archivedAt||"—"),td(c.archivedBy||"—")],c.name)); }
    else { const list=suppliersLocal.filter(s=>s.status==="Inactive"); headers=["","Supplier","Archived On","Archived By"]; keyOf=s=>String(s.id);
      rows=list.map(s=>tr([td(React.createElement("input",{type:"checkbox",checked:!!archiveChecked[keyOf(s)],onChange:this.toggleArchiveCheck(keyOf(s))})),td(s.name),td(s.archivedAt||"—"),td(s.archivedBy||"—")],s.id)); }
    return React.createElement("div",null,[
      React.createElement("div",{className:"archive-tabs"},[...tabs.map(([k,l])=>React.createElement("button",{key:k,onClick:this.setArchiveTab(k),style:{padding:"8px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:archiveTab===k?COLORS.brand:"#fff",color:archiveTab===k?"#fff":COLORS.text,border:"1px solid "+(archiveTab===k?COLORS.brand:COLORS.border)}},l)),btn("Refresh",()=>this.reloadCatalog().catch(e=>this.toast(e.message,"error")))]),
      checkedCount?React.createElement("div",{style:{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center",marginBottom:10}},[React.createElement("span",{style:{fontSize:12,fontWeight:700,color:COLORS.textSoft}},checkedCount+" selected"),btn("Restore",this.restoreArchived,"green"),btn("Delete Permanently",this.openArchiveConfirm,"danger")]):null,
      rows.length===0?card(React.createElement("div",{style:{padding:20,textAlign:"center",color:COLORS.textMuted,fontSize:13}},"Nothing archived in this category.")):this.recordTable("archive-"+archiveTab,headers,rows),
      archiveConfirmOpen?React.createElement("div",{style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50}},
        React.createElement("div",{style:{width:380,maxWidth:'calc(100vw - 32px)',maxHeight:'calc(100dvh - 32px)',overflowY:'auto',background:"#fff",borderRadius:14,padding:20}},[
          React.createElement("div",{key:"t",style:{fontWeight:800,marginBottom:8,color:COLORS.red}},"Delete Permanently?"),
          React.createElement("div",{key:"m",style:{fontSize:13,color:COLORS.textSoft,marginBottom:16}},"This is a hard, irreversible removal — unlike Archive, it cannot be undone via Restore."),
          React.createElement("div",{key:"a",style:{display:"flex",gap:8}},[React.createElement("button",{key:"c",onClick:this.closeArchiveConfirm,style:{flex:1,padding:10,background:"#f7f9fc",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Cancel"),React.createElement("button",{key:"d",onClick:this.deletePermanently,style:{flex:1,padding:10,background:COLORS.red,color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer"}},"Delete Permanently")]),
        ])):null,
    ]);
  }
  buildAdmReceivingApprovals(){ return this.buildPurchaseHistory(); }
  buildAdmInventoryApprovals(){ const {adjustmentsLocal,data}=this.state; if(!adjustmentsLocal) return null;
    const h=React.createElement,filter=this.state.adjustmentFilter||'',pending='Pending Admin Approval';
    const list=adjustmentsLocal.filter(a=>!filter||a.status===filter).slice().sort((a,b)=>(b.status===pending)-(a.status===pending));
    return h('div',null,[moduleTitle("Inventory Adjustment Approvals"),
      h('div',{className:'sa-filters'},h('label',null,['Status ',h('select',{value:filter,onChange:e=>{this.setState({adjustmentFilter:e.target.value});this.setTableView('adjustment-approvals',{page:1});}},[['','All Statuses'],[pending,'Pending'],['Approved','Approved'],['Rejected','Rejected']].map(([v,l])=>h('option',{key:v,value:v},l)))])),
      this.recordTable('adjustment-approvals',['Reference','Product Name','Quantity Change','Submitted By','Status','Actions'],list.map(a=>{
        const name=data.PRODUCTS.find(p=>p.id===a.productId)?.name||'—',by=String(a.remarks||'').replace(/^Submitted by /i,''),short=String(a.id).length>12?'ADJ-…'+String(a.id).slice(-6):a.id;
        return tr([td(h('span',{title:a.id},short)),td(name),td(a.qtyChange),td(by),td(badge(a.status)),td(this.viewButton('adjustment-'+a.id,name,[['Reference',a.id],['Reason',a.reason],['Quantity Change',a.qtyChange],['Submitted By',by],['Comment',a.comment],['Status',statusLabel(a.status)]],a.status===pending?[['Reject',this.rejectAdjustment(a.id),'danger'],['Approve',this.approveAdjustment(a.id),'primary']]:[]))],a.id);
      })),
    ]);
  }
  scheduleReport=()=>{
    clearTimeout(this.reportFilterTimer);this.reportRequestId=(this.reportRequestId||0)+1;this.reportController?.abort();
    this.reportFilterTimer=setTimeout(()=>{if(this.state.screen==='admReports')this.generateReport();},300);
  };
  clearReportDates=()=>this.setState(s=>({reportFilters:{...s.reportFilters,from:'',to:''},reportFilterOpen:null}),this.scheduleReport);
  setReportFilter=(key,value)=>{if(key==='type'){this.reportRequestId=(this.reportRequestId||0)+1;this.reportController?.abort();}return this.setState(s=>({reportFilters:{...(s.reportFilters||{type:'sales'}),[key]:value,...(key==='category'?{subcategoryId:'',brandId:'',productId:''}:['brandId','subcategoryId','supplierId','type'].includes(key)?{productId:''}:{}),...(key==='type'?{batch:'',supplierId:'',status:'',audit:'',expiryStatus:'',lowStock:'',paymentMode:'',manager:'',category:'',brandId:'',subcategoryId:'',...(value==='inventory'?{from:'',to:''}:{})}:{})},reportFilterOpen:['from','to'].includes(key)?s.reportFilterOpen:null,...(key==='type'?{reportResult:null,reportAppliedFilters:null,reportError:'',reportLoading:false}:{})}),this.scheduleReport);};
  resetReportFilters=()=>this.setState({reportFilters:{type:this.state.reportFilters?.type||'sales'},reportFilterOpen:null},this.scheduleReport);
  generateReport=async()=>{
    clearTimeout(this.reportFilterTimer);
    const filters={...(this.state.reportFilters||{type:'sales'})};
    const requestId=(this.reportRequestId||0)+1;this.reportRequestId=requestId;
    this.reportController?.abort();
    if(filters.from&&filters.to&&filters.from>filters.to){this.setState({reportLoading:false,reportError:'Choose an end date on or after the start date.'});return;}
    const controller=new AbortController();this.reportController=controller;
    const timeout=setTimeout(()=>controller.abort(),90000);
    this.setState({reportLoading:true,reportError:''});
    try{
      const response=await this.sessionFetch('/reports/data?'+new URLSearchParams(Object.entries(filters).filter(([,v])=>v)),{headers:{Accept:'application/json'},signal:controller.signal,cache:'no-store'});
      const body=await response.json();if(!response.ok)throw new Error(body.message||'Could not load report.');
      if(!Array.isArray(body.rows)||!body.columns||typeof body.columns!=='object')throw new Error('The report response was incomplete. Please retry.');
      if(this.reportRequestId===requestId)this.setState(s=>({reportLoading:false,reportResult:body,reportAppliedFilters:filters,tableViews:{...s.tableViews,'generated-report':{...s.tableViews?.['generated-report'],page:1,query:''}}}));
    }catch(error){if(this.reportRequestId===requestId)this.setState({reportLoading:false,reportError:error.name==='AbortError'?'The report request timed out. Retry to load the latest records.':error.message});}
    finally{clearTimeout(timeout);if(this.reportRequestId===requestId)this.reportController=null;}
  };
  generalTableFilter(sections){
    const h=React.createElement,chosen=this.state.generalTables||[];
    const toggle=type=>this.setState({generalTables:chosen.includes(type)?chosen.filter(x=>x!==type):[...chosen,type]});
    return h('details',{key:'general-tables',className:'inventory-columns general-table-filter'},[h('summary',null,'Table Filter: '+(chosen.length?chosen.length+' of '+sections.length+' shown':'none shown')),
      h('div',null,[...sections.map(section=>h('label',{key:section.type},[h('input',{type:'checkbox',checked:chosen.includes(section.type),onChange:()=>toggle(section.type)}),section.title+' ('+section.rows.length.toLocaleString('en-PH')+')'])),
        h('span',{key:'actions',className:'general-table-actions'},[h('button',{type:'button',className:'report-clear',onClick:()=>this.setState({generalTables:sections.map(x=>x.type)})},'Select all'),h('button',{type:'button',className:'report-clear',onClick:()=>this.setState({generalTables:[]})},'Clear')])])]);
  }
  generalReportSections(sections){
    const h=React.createElement,chosen=this.state.generalTables||[];
    return h('div',{className:'general-report'},[
      ...sections.filter(section=>chosen.includes(section.type)).map(section=>h('section',{key:section.type,className:'general-report-section'},[
        h('h2',null,section.title+' ('+section.rows.length.toLocaleString('en-PH')+')'),section.type==='inventory'?h('p',null,'Current stock as of '+section.generated):null,
        this.recordTable('general-'+section.type,[...Object.keys(section.columns),...(section.type==='payables'?['Actions']:[])],section.rows.map((row,i)=>tr([
          ...Object.values(section.columns).map(key=>td(row[key]==null?'-':(section.moneyKeys||[]).includes(key)?Number(row[key]).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2}):row[key],(section.numericKeys||[]).includes(key)?{textAlign:'right'}:{})),
          ...(section.type==='payables'?[td(btn('View Record Details',()=>this.setState({supplierRecordDetail:row})))]:[])
        ],i)),{emptyMessage:'No records for the selected filters.'}),h('p',{className:'report-filter-hint'},section.note)
      ])),
      chosen.length?null:h('p',{key:'hint',className:'report-filter-hint'},'No table shown. Use Table Filter above to pick tables. Downloads and printing include only the selected tables.')
    ]);
  }
  supplierRecordDetails(){
    const h=React.createElement,row=this.state.supplierRecordDetail;if(!row)return null;
    const close=()=>this.setState({supplierRecordDetail:null});
    if(row.outstandingQty!==undefined)return h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'supplier-balance-report-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('header',{className:'po-dialog-header'},[h('h2',{id:'supplier-balance-report-title'},row.supplier+' / '+row.reportPo),btn('Close',close)]),
      h('div',{className:'po-dialog-body'},[table(['Field','Details'],Object.entries({'Product Name':row.name,'Receipt Date':row.date,'Missing Qty':row.missingQty??'Needs Review','Damaged Qty':row.damagedQty??'Needs Review','Stock Unit':row.unit,'Unit Cost (₱)':row.unitCost==null?'Needs Review':peso(row.unitCost),'Supplier Balance (₱)':row.balance==null?'Needs Review':peso(row.balance),'Status':row.status}).map(([label,value])=>tr([td(label),td(value)],label))),h('p',{className:'supplier-record-full-remarks'},row.remarks),
        this.recordTable('supplier-report-history',['Date and Time','Type','Accepted Qty','Damaged Qty','Remarks'],(row.history||[]).map(e=>tr([td(e.created_at),td(e.type),td(e.accepted),td(e.damaged),td(e.reason||'')],e.id)))]),
      h('footer',{className:'dialog-actions'},[h('a',{className:'kita-button',href:'/purchase-orders/'+encodeURIComponent(row.reportPo)+'/report',target:'_blank',rel:'noopener'},'Print Report'),btn('Close',close)])]);

    return h('dialog',{className:'purchase-details-dialog po-order-dialog','aria-labelledby':'supplier-record-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('header',{className:'po-dialog-header'},[h('h2',{id:'supplier-record-title'},'Supplier Record'),btn('Close',close)]),
      h('div',{className:'po-dialog-body'},[
        table(['Field','Details'],Object.entries({'Supplier Name':row.supplier,'PO No.':row.reportPo,'Receiving No.':row.receiptId,'Type':row.kind,'Entry Date':row.date,'Recorded By':row.manager,'Document / Reference':row.reference,'Purchase Value (₱)':peso(row.debit||0),'Historical Payment / Credit (₱)':peso(row.credit||0)}).map(([label,value])=>tr([td(label),td(value||'-')],label))),
        h('h3',null,'Remarks'),h('p',{className:'supplier-record-full-remarks'},row.remarks||'No remarks.'),h('p',null,'The receipt report includes the item details.')]),
      h('footer',{className:'dialog-actions'},[row.receiptId?h('a',{className:'kita-button',href:'/receipts/'+encodeURIComponent(row.receiptId)+'/report',target:'_blank',rel:'noopener'},'Print Report'):null,btn('Close',close)])]);
  }
  reportReceiptDetails(){
    const h=React.createElement,row=this.state.reportReceiptDetail;if(!row)return null;
    const close=()=>this.setState({reportReceiptDetail:null});
    return h('dialog',{className:'purchase-details-dialog','aria-labelledby':'report-receipt-title',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:e=>{e.preventDefault();close();}},[
      h('h2',{id:'report-receipt-title'},row.receivingId),
      h('p',null,[row.reportPo,row.batch,row.supplier,row.manager,row.date].filter(Boolean).join(' | ')),
      table(['Product ID','Product Name','Stock Unit','Received Qty','Unit Cost (₱)','Total Cost (₱)'],[tr([td(row.productId),td(row.name),td(row.unit),td(row.deliveredQty),td(peso(row.unitCost||0)),td(peso(row.amount||0))],row.id)]),h('p',null,row.remarks),
      h('div',{className:'dialog-actions'},[btn('Close',close),h('a',{className:'kita-button',href:'/receipts/'+encodeURIComponent(row.receivingId)+'/report',target:'_blank',rel:'noopener'},'Print Receipt')])]);
  }
  buildAdmReports(){
    const h=React.createElement,s=this.state,d=s.data,f=s.reportFilters||{type:'sales'},loaded=s.reportResult;
    const resultType=s.reportAppliedFilters?.type||f.type;
    const normalizeFilters=filters=>JSON.stringify(Object.entries(filters||{type:'sales'}).filter(([,value])=>value).sort(([a],[b])=>a.localeCompare(b)));
    const pendingFilters=!!loaded&&normalizeFilters(f)!==normalizeFilters(s.reportAppliedFilters);
    const common={'Product Name':'product','Category':'category','Brand':'brand','Subcategory':'subcategory'};
    const schemas={general:{'Section':'section','Record':'record','Field / Metric':'metric','Value':'value'},
      receiving:{'PO No.':'reportPo','Receiving No.':'reference','Supplier':'supplier','Product Name':'product','Remarks':'remarks','Discrepancy':'discrepancyType','Condition':'condition','Received':'quantity'},
      expiry:{'Product ID':'code','Batch':'batch','Product Name':'product','Category':'category','Manufacturer':'manufacturer','Expiration Date':'expiryDate','Stock Remaining':'remaining','Unit':'unit','Expiration Status':'status'},
      sales:{'Transaction No.':'reference','Sale Date':'date',...common,'Status':'status','Quantity':'quantity','Line Total (₱)':'amount','Refunded (₱)':'refunded'},
      inventory:{...common,'Product ID':'id','Barcode':'barcode','Stock Unit':'unit','Qty on Hand':'stockOnHand','Available Qty':'sellableStock','Expired Qty':'expiredStock','Recalled Qty':'recalledStock','Reserved Qty':'reservedStock','Availability Remarks':'exclusionReason','Minimum Stock':'minimum','Stock Condition':'stockCondition','Inventory Value (₱)':'inventoryValue','Valuation Basis':'valuationBasis','Selling Price (₱)':'price','Item Status':'status'},
      receipts:{...common,'Product ID':'productId','Manufacturer':'manufacturer','PO No.':'poId','Received Date':'date','Receiving No.':'reference','Supplier':'supplier','Quantity Received':'quantity','Remaining Now':'remaining','Unit Cost (₱)':'cost','Batch':'batch','Manufactured':'manufacturedDate','Expiration Date':'expiryDate'},
      movements:{...common,'Recorded at':'date','Type':'movement','Reference':'reference','Change':'change','Before':'before','After':'after'}
    };
    schemas.batches=schemas.receipts;
    schemas.payments={'Transaction No.':'reference','Date':'date','Cashier':'cashier','Payment Mode':'mode','Payment Reference':'paymentReference','Total (₱)':'total','Amount Received (₱)':'received','Change (₱)':'change','Status':'status'};
    schemas.write_offs=schemas.disposals={'Reference':'reference','Date':'date','Product Name':'product','Batch':'batch','Quantity':'quantity','Cost Value (₱)':'value','Reason':'reason','Recorded By':'actor'};
    schemas.voided_sales={'Transaction No.':'reference','Sale Date':'date','Voided At':'actedAt','Cashier':'cashier','Sale Total (₱)':'total','Reason':'reason','Approved By':'approver'};
    schemas.exchanged_sales={'Transaction No.':'reference','Sale Date':'date','Exchanged At':'actedAt','Cashier':'cashier','Sale Total (₱)':'total','Replacement Item':'replacement','Replacement Transaction':'replacementTransaction','Reason':'reason','Approved By':'approver'};
    schemas.cashier_performance={'Cashier':'cashier','Transactions':'transactions','Gross Sales (₱)':'gross','Refunds (₱)':'refunded','Net Sales (₱)':'net','Average Sale (₱)':'average','Voided Sales':'voids','Shifts':'shifts','Cash Over / Short (₱)':'cashVariance'};
    schemas.manager_performance={'Manager':'manager','Refunds Approved':'refunds','Voids Approved':'voids','Exchanges Approved':'exchanges','Shifts Approved':'shiftApprovals','Purchase Requests':'requests','Deliveries Received':'deliveries','Stock Actions Recorded':'stockActions'};
    schemas.purchase_orders={'PO No.':'reportPo','Order Date':'date','Supplier':'supplier','Requested By':'manager','Product Name':'name','Ordered Qty':'orderedQty','Accepted Here':'deliveredQty','Outstanding Qty':'outstandingQty'};
    schemas.outstanding_orders=schemas.purchase_orders;
    schemas.orders={'PO No.':'reportPo','Order Date':'date','Supplier':'supplier','Requested By':'manager','Expected Delivery':'expectedDeliveryDate','Product Name':'name','Ordered Qty':'orderedQty','Accepted Here':'deliveredQty','Outstanding Qty':'outstandingQty','Order Status':'status'};
    schemas.purchase_orders={'PO No.':'reportPo','Batch':'batch','Receiving No.':'receivingId','Product ID':'productId','Product Name':'name','Stock Unit':'unit','Received Qty':'deliveredQty','Unit Cost (₱)':'unitCost','Total Cost (₱)':'amount','Supplier':'supplier','Received By':'manager','Date Received':'date','Inspection Remarks':'remarks'};
    schemas.purchases={'Receipt Date':'date','PO No.':'reportPo','Receiving No.':'receivingId','Supplier':'supplier','Product Name':'name','Accepted Qty':'deliveredQty','Batch':'batchNumber'};
    schemas.supplier_book={'Supplier Name':'supplier','PO No.':'reportPo','Receiving No.':'receiptId','Type':'kind','Entry Date':'date','Recorded By':'manager','Purchase Value (₱)':'debit','Historical Payment / Credit (₱)':'credit','Remarks':'remarks'};
    schemas.payables={'Supplier Name':'supplier','PO No.':'reportPo','Receipt Date':'date','Product Name':'name','Missing Qty':'missingQty','Damaged Qty':'damagedQty','Stock Unit':'unit','Unit Cost (₱)':'unitCost','Supplier Balance (₱)':'balance','Status':'status','Remarks':'remarks'};
    const r=loaded||{title:'Report results',columns:schemas[f.type]||{'PO No.':'reportPo','Supplier':'supplier','Product Name':'name','Ordered Qty':'orderedQty','Outstanding Qty':'outstandingQty'},rows:[],labels:{},summary:{}};
    const supplierReport=['supplier_book','payables'].includes(resultType);
    const displayColumns=supplierReport?schemas[resultType]:r.columns;
    const appliedLabels=Object.entries(r?.labels||{}).filter(([key])=>key!=='Type').map(([key,value])=>key+': '+value).join(', ');
    const emptyMessage=h('div',{className:'report-table-message',role:s.reportError?'alert':'status','aria-live':'polite'},s.reportLoading?'Loading report records. Please wait...':s.reportError?'Unable to update the report. '+s.reportError:!loaded?'Choose filters, then Refresh.':'No results found'+(appliedLabels?' for '+appliedLabels:'')+'. Change or clear the filters and try again.');
    const reportGroups=[
      ['Overview',[['general','General (all reports)','Summary of every report.']]],
      ['Sales',[['sales','Sales details','Items sold and amounts.']]],
      ['Inventory',[['inventory','Stock on hand','Current quantities.'],['receipts','Stock received','Received products, batches and costs.'],['movements','Stock changes','Stock movements.'],['expiry','Expiring products','Expiration dates.']]],
      ['Purchasing',[['orders','Purchase Orders','Supplier orders and their status.'],['receiving','Delivery discrepancies','Missing or damaged deliveries.']]],
      ['Suppliers & balances',[['payables','Supplier balances','Goods owed by suppliers.']]],
      ['Payments & stock removals',[['payments','Payment transactions','Cash and QR Ph payments.'],['voided_sales','Voided sales','Sales cancelled with a manager PIN.'],['exchanged_sales','Exchanged sales','Sales exchanged for another item.'],['write_offs','Stock write-offs','Damaged, spoiled or lost stock.'],['disposals','Stock disposals','Expired or discarded stock.']]],
      ['People',[['cashier_performance','Cashier performance','Sales, refunds, voids and cash over/short per cashier.'],['manager_performance','Manager performance','Approvals, requests and deliveries handled per manager.']]],
    ];
    const products=d.PRODUCTS.filter(p=>(!f.category||p.category===f.category)&&(!f.subcategoryId||String(p.subcategoryId)===String(f.subcategoryId))&&(!f.brandId||String(p.brandId)===String(f.brandId))&&(['receipts','batches','purchases','receiving','expiry'].includes(f.type)||!f.supplierId||String(p.supplierId)===String(f.supplierId)));
    const facets=[['category','Category',d.CATEGORIES.map(c=>[c.name,c.name])],['subcategoryId','Subcategory',this.subcategoriesFor(f.category,true).map(c=>[c.id,c.name])],['brandId','Brand',this.brandFilterOptions(f.category)],['supplierId','Supplier',d.SUPPLIERS.map(p=>[p.id,p.name])],['productId','Product Name',products.map(p=>[p.id,this.productLabel(p)+' #'+p.id])]].filter(([key])=>f.type!=='general'&&!['cashier_performance','manager_performance','payments','write_offs','disposals','voided_sales','exchanged_sales'].includes(f.type)&&(!['supplier_book','payables'].includes(f.type)||key==='supplierId'));
    const selected=facets.filter(([key])=>f[key]);
    const activeCount=selected.length+(f.status?1:0)+(f.audit?1:0)+(f.expiryStatus?1:0)+(f.lowStock?1:0)+(f.from||f.to?1:0)+(f.batch?1:0)+(f.manager?1:0)+(f.paymentMode?1:0);
    const open=s.reportFilterOpen,facet=facets.find(([key])=>key===open);
    const labelFor=(options,value)=>options.find(([id])=>String(id)===String(value))?.[1]||value;
    const exportBlocked=!!s.reportLoading||!!s.reportError||pendingFilters||!loaded||(resultType==='general'&&!(s.generalTables||[]).length);
    const pdfRows=resultType==='general'?(r.sections||[]).filter(x=>(s.generalTables||[]).includes(x.type)).reduce((n,x)=>n+((x.rows||[]).length),0):0;
    const exportProps=format=>({'aria-disabled':exportBlocked,tabIndex:exportBlocked?-1:0,href:exportBlocked?undefined:url(format),onClick:e=>{if(exportBlocked){e.preventDefault();return;}if(format==='pdf'&&pdfRows>1500){e.preventDefault();this.toast('The selected tables have '+pdfRows.toLocaleString()+' rows, which is too many for a PDF. Select fewer tables, or download Excel or CSV.','error');}}});
    const url=format=>'/reports/data?'+new URLSearchParams({...Object.fromEntries(Object.entries(s.reportAppliedFilters||{}).filter(([,v])=>v)),...(resultType==='general'?{tables:(s.generalTables||[]).join(',')}:{}),format});
    const plain=(key,label,control)=>h('label',{key,className:'report-status-filter'},[label,control]);
    const filterButton=(key,label,active,disabled=false)=>h('button',{key,type:'button',className:'report-filter-button'+(active?' is-selected':''),'aria-expanded':open===key,'aria-controls':'report-filter-options',disabled,onClick:()=>this.setState({reportFilterOpen:open===key?null:key}),title:disabled?'Choose a category first':undefined},[label,h('span',{'aria-hidden':true},open===key?'\u25b4':'\u25be')]);
    return h('div',{className:'reports-page'+(supplierReport?' supplier-records-page supplier-report-'+resultType:'')},[moduleTitle('Reports'),this.reportReceiptDetails(),this.supplierRecordDetails(),
      h('section',{className:'report-filter-bar','aria-label':'Report filters'},[
        h('div',{className:'report-filter-actions'},[h('strong',null,'Filters'+(activeCount?' ('+activeCount+')':'')),
          h('label',{key:'type',className:'report-status-filter report-type-filter'},['Report Type',h('select',{'aria-label':'Report type',value:f.type,onChange:e=>this.setReportFilter('type',e.target.value)},reportGroups.map(([group,reports])=>h('optgroup',{key:group,label:group},reports.map(([value,label])=>h('option',{key:value,value},label)))))]),
          f.type==='general'&&loaded&&resultType==='general'?this.generalTableFilter(r.sections||[]):null,
          // Every filter is a plain labelled field; nothing opens a hidden panel.
          ...facets.map(([key,label,options])=>plain(key,label,h('select',{'aria-label':label,value:f[key]||'',disabled:key==='subcategoryId'&&!f.category,title:key==='subcategoryId'&&!f.category?'Choose a category first':undefined,onChange:e=>this.setReportFilter(key,e.target.value)},[['','All'],...options].map(([value,name])=>h('option',{key:value,value},name))))),
          f.type==='payments'?plain('paymentMode','Payment Mode',h('select',{'aria-label':'Payment mode',value:f.paymentMode||'',onChange:e=>this.setReportFilter('paymentMode',e.target.value)},[['','All'],['Cash','Cash'],['QR Ph','QR Ph']].map(([value,label])=>h('option',{key:value,value},label)))):null,
          ['sales','inventory','orders'].includes(f.type)?plain('status','Status',h('select',{'aria-label':'Report status',value:f.status||'',onChange:e=>this.setReportFilter('status',e.target.value)},['',...(f.type==='sales'?['Completed','Paid','Pending Payment','Partially Refunded','Refunded','Voided','Exchanged','Cancelled','Payment Failed']:f.type==='inventory'?['Active','Inactive']:['Approved / Waiting for Delivery','Partially Received','Fully Received','Cancelled'])].map(value=>h('option',{key:value,value},value?statusLabel(value):'All')))):null,
          f.type==='receiving'?plain('audit','Discrepancy',h('select',{'aria-label':'Report discrepancy',value:f.audit||'',onChange:e=>this.setReportFilter('audit',e.target.value)},[['','All'],['missing','Missing'],['damaged','Damaged'],['flagged','Other discrepancies'],['none','No discrepancy']].map(([value,label])=>h('option',{key:value,value},label)))):null,
          f.type==='expiry'?plain('expiryStatus','Expiration Status',h('select',{'aria-label':'Expiration Status',value:f.expiryStatus||'',onChange:e=>this.setReportFilter('expiryStatus',e.target.value)},['','Nearly expired','Expired','Critical','Warning','Good','Unknown'].map(value=>h('option',{key:value,value},value?statusLabel(value):'All')))):null,
          ['receipts','batches','purchase_orders','purchases'].includes(f.type)?plain('batch','Batch Number',h('input',{'aria-label':'Batch number',value:f.batch||'',onChange:e=>this.setReportFilter('batch',e.target.value)})):null,
          ['orders','purchase_orders','outstanding_orders','purchases','supplier_book','payables'].includes(f.type)?plain('manager',f.type==='purchase_orders'?'Received By':'Requested / Recorded By',h('input',{'aria-label':'Recorded by',placeholder:'Full name',value:f.manager||'',onChange:e=>this.setReportFilter('manager',e.target.value)})):null,
          f.type==='inventory'?h('label',{key:'low',className:'report-status-filter report-low-stock'},[h('span',null,'Stock level'),h('span',{className:'report-low-stock-choice'},[h('input',{type:'checkbox',checked:!!f.lowStock,onChange:e=>this.setReportFilter('lowStock',e.target.checked?'1':'')}),'Low stock only'])]):null,
          ...(f.type!=='inventory'?[plain('from','From',h('input',{type:'date',value:f.from||'',max:f.to||undefined,onChange:e=>this.setReportFilter('from',e.target.value)})),plain('to','To',h('input',{type:'date',value:f.to||'',min:f.from||undefined,onChange:e=>this.setReportFilter('to',e.target.value)}))]:[]),
          f.type==='sales'?null:h('label',{key:'search',className:'report-search'},[h('span',{className:'sr-only'},'Search Report Records'),h('input',{type:'search',placeholder:'Search transaction, product, category...',value:s.tableViews['generated-report']?.query||'',onChange:e=>this.setTableView('generated-report',{query:e.target.value,page:1})})]),
          activeCount?h('button',{key:'clear',type:'button',className:'report-clear',onClick:this.resetReportFilters},'Clear All'):null,
          h('button',{key:'refresh',type:'button',className:'kita-button kita-button--primary refresh-action',disabled:!!s.reportLoading,onClick:this.generateReport},s.reportLoading?'Refreshing...':'Refresh')
        ])
      ]),
      h('p',{role:'status','aria-live':'polite',className:'report-filter-hint'},s.reportLoading?'Updating results below...':s.reportError?'Results could not be updated.':pendingFilters?'Updating filtered results...':loaded?(resultType==='general'?(r.sections||[]).reduce((n,part)=>n+part.rows.length,0):r.rows.length)+(resultType==='expiry'?' tracked batch items':' matching records'):'Click Refresh to load your report.'),
      s.reportError?h('div',{role:'alert'},[s.reportError,btn('Retry',this.generateReport)]):null,
      h('section',{key:'report-results',className:'report-results','aria-label':'Report results','aria-busy':!!s.reportLoading},[
        h('div',{className:'report-results-header'},[h('h2',null,r.title),loaded?h('div',{className:'action-group'},[h('a',{className:'kita-button',...exportProps('pdf'),download:true},'Download PDF'),h('a',{className:'kita-button',...exportProps('xlsx'),download:true},'Download Excel'),h('a',{className:'kita-button',...exportProps('csv'),download:true},'Download CSV'),h('a',{className:'kita-button',...exportProps('print'),target:'_blank',rel:'noopener'},'Print Report')]):null]),
        loaded?h('p',{className:'report-filter-hint'},(s.reportLoading||s.reportError||pendingFilters?'Showing the last successfully loaded results. ':'')+'Generated: '+r.generated):null,
        h('p',{className:'report-filter-hint'},Object.entries(r.labels||{}).map(([key,value])=>key+': '+value).join(' | ')),
        resultType==='general'?this.generalReportSections(r.sections||[]):this.recordTable('generated-report',[...Object.keys(displayColumns),...(['purchase_orders','supplier_book','payables'].includes(resultType)?['Actions']:[])],r.rows.map((row,i)=>tr([...Object.values(displayColumns).map(key=>td(row[key]==null?'-':supplierReport&&key==='remarks'?h('span',{className:'supplier-record-remarks',title:row[key]},row[key]):['reportPo','poId'].includes(key)?(['purchase_orders','supplier_book','payables'].includes(resultType)?row[key]:React.cloneElement(this.purchaseReportLink(row[key]),{},row[key])):key==='status'?(resultType==='expiry'?h('span',{className:'expiry-status expiry-status--'+String(row[key]).toLowerCase()},row[key]):badge(row[key])):(r.moneyKeys||[]).includes(key)?Number(row[key]).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2}):row[key],{...((r.numericKeys||[]).includes(key)?{textAlign:'right',fontVariantNumeric:'tabular-nums'}:{}),...(supplierReport&&['reportPo','receiptId','date'].includes(key)?{whiteSpace:'nowrap'}:{})})),...(['purchase_orders','supplier_book','payables'].includes(resultType)?[td(btn('View Record Details',()=>this.setState(supplierReport?{supplierRecordDetail:row}:{reportReceiptDetail:row})),{textAlign:'center'})]:[])],i)),resultType==='sales'?{emptyMessage,columnPicker:true,defaultHidden:['Category','Brand','Subcategory','Promotion Discount (₱)','Customer Discount Type','Senior/PWD/Employee Discount (₱)','Price Override Discount (₱)']}:resultType==='inventory'?{emptyMessage,externalSearch:true,columnPicker:true,defaultHidden:['Brand','Subcategory','Barcode','Expired Qty','Recalled Qty','Reserved Qty','Availability Remarks','Minimum Stock','Valuation Basis']}:{emptyMessage,externalSearch:true}),
        !r.rows.length&&activeCount?h('div',{className:'action-group'},[h('span',null,'Try removing a filter to see more records.'),btn('Clear All Filters',this.resetReportFilters)]):null,

        h('p',{className:'report-filter-hint'},r.note)
      ])
    ]);
  }
  buildAdmManagers(){
    const h=React.createElement,{accountsLocal,acctModalOpen,acctModalMode,acctForm:f}=this.state;
    const roles=this.state.role==="manager"?["cashier"]:this.state.role==="superadmin"?["admin"]:["cashier","manager"];
    const title=this.state.role==="superadmin"?"User Management":this.state.role==="manager"?"Cashier Accounts":"Account Management";
    const input=(key,label,type="text")=>h("label",{key,style:{display:"block",fontSize:12,fontWeight:700,marginBottom:10}},[label,h("input",{type,"data-field":"acct-"+key,value:f[key]||"",onChange:this.setAcctField(key),autoComplete:type==="password"?"new-password":"off",style:{width:"100%",boxSizing:"border-box",padding:10,marginTop:4,border:"1px solid "+COLORS.border,borderRadius:8}})]);
    return h("div",null,[moduleTitle(title),btn("Create Account",this.openAcctModal("create"),"primary"),
      h("div",{className:"sa-filters"},[
        this.state.role!=="manager"?h("label",null,["Role ",h("select",{value:this.state.acctRoleFilter,onChange:e=>{this.setState({acctRoleFilter:e.target.value});this.setTableView("accounts",{page:1});}},[h("option",{value:""},"All Roles"),...roles.map(r=>h("option",{value:r,key:r},r.replace(/^./,c=>c.toUpperCase())))])]):null,
        h("label",null,["Status ",h("select",{value:this.state.acctStatusFilter,onChange:e=>{this.setState({acctStatusFilter:e.target.value});this.setTableView("accounts",{page:1});}},[h("option",{value:""},"All Statuses"),...['Active','Inactive'].map(v=>h("option",{value:v,key:v},v))])])
      ]),
      this.recordTable("accounts",["Name",this.state.role==="superadmin"?"Email":"Email / Username","Role","Status","Password Setup","Created","Last OTP Login","Actions"],(accountsLocal||[]).filter(a=>(this.state.role==="manager"||!this.state.acctRoleFilter||a.role===this.state.acctRoleFilter)&&(!this.state.acctStatusFilter||a.status===this.state.acctStatusFilter)).map(a=>tr([td(a.name),td([h("div",null,a.email),this.state.role!=="superadmin"?h("small",null,a.username||""):null]),td(String(a.role||"").replace(/^./,c=>c.toUpperCase())),td(h("span",{className:"sa-status "+(a.status==="Active"?"sa-status--healthy":"sa-status--inactive")},a.status.toUpperCase())),td(a.must_change_password?"Password Change Required":"Password Set"),td(a.dateCreated||"Not recorded"),td(a.lastOtpLogin||"Not recorded"),td(this.viewButton('account-'+a.role+'-'+a.id,a.name,[['Email',a.email],...(this.state.role!=="superadmin"?[['Employee ID',a.username]]:[]),['Role',String(a.role||"").replace(/^./,c=>c.toUpperCase())],['Status',a.status],['Password Setup',a.must_change_password?"Password Change Required":"Password Set"],['Created',a.dateCreated],['Last OTP Login',a.lastOtpLogin]],[[a.status==="Active"?"Deactivate":"Activate",()=>this.changeAccountStatus(a),a.status==="Active"?'danger':undefined],a.status==="Active"?[a.must_change_password?"Resend Setup Email":"Send Password Reset",()=>this.sendAccountEmail(a)]:null,["Edit Account",this.openAcctModal("edit",a),'primary']]))],a.role+"-"+a.id))),
      acctModalOpen?h("div",{key:"modal",style:{position:"fixed",inset:0,background:"rgba(15,31,74,0.38)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:50,padding:16}},
        h("div",{role:"dialog","aria-modal":true,"aria-label":acctModalMode==="create"?"Create Account":"Edit Account",style:{width:400,maxHeight:"85vh",overflowY:"auto",background:"#fff",borderRadius:14,padding:20}},[
          h("h3",{key:"title"},acctModalMode==="create"?"Create Account":"Edit Account"),input("first_name","First Name *"),input("last_name","Last Name *"),input("email","Email *","email"),this.state.role!=='superadmin'?input("username","Employee ID (Optional)"):null,
          this.state.role!=='manager'?h('label',{key:'role',className:'field-group'},['Role',h('input',{value:acctModalMode==='create'?(this.state.role==='superadmin'?'Admin':this.state.role==='admin'?'Manager':'Cashier'):statusLabel(f.role),readOnly:true,'aria-readonly':true})]):null,
          h("p",null,"Temporary credentials are emailed to new accounts. Password setup is required on first login."),
          acctModalMode==="create"?null:h("label",{key:"status"},["Status",h("select",{value:f.status,onChange:this.setAcctField("status"),style:{width:"100%",padding:10,marginBottom:10}},(acctModalMode==="create"?["Active"]:["Active","Inactive"]).map(status=>h("option",{key:status},status)))]),
          this.state.acctError?h("p",{key:"error",role:"alert",style:{color:COLORS.red}},this.state.acctError):null,
          h("div",{key:"buttons",style:{display:"flex",gap:8}},[btn("Cancel",this.closeAcctModal),h("button",{type:"button",className:"kita-button kita-button--primary",disabled:!!this.accountBusy,onClick:this.saveAccount},this.accountBusy?"Saving...":f.id?"Save Changes":"Create Account")]),
        ])):null,
    ]);
  }

  buildAdmNotifications(){
    return React.createElement('div',null,[moduleTitle('Your Notifications'),btn('Refresh',this.retryNotifications),
      this.state.notificationError?React.createElement('p',{role:'alert'},this.state.notificationError):null,
      this.recordTable('notifications',['Time','Event','Message'],(this.state.mgrNotificationsLocal||[]).map(n=>tr([td(n.created_at),td(n.type),td(n.message)],n.id))),
      this.state.notificationNext?btn('Load Older Notifications',this.loadMoreNotifications):null]);
  }

  // ---- Super Admin screens ----
  handleSessionResponse=(response,body)=>{
    if(this.state.authStep==='in'&&[401,419].includes(response.status))this.endClientSession(body?.deactivated?body.message:'Your session has ended. Please sign in again.',body?.csrf_token);
  };
  confirmAccountStatus=account=>this.requestConfirmation(`${account.status==="Inactive"?"Deactivate":"Activate"} Account?\n\nAre you sure you want to ${account.status==="Inactive"?"deactivate":"reactivate"} ${account.name}?${account.status==="Inactive"?"\n\nThis user will no longer be able to log in to KITA until their account is reactivated.":""}`);
  sendAccountEmail=async account=>{
    const setup=!!account.must_change_password;
    if(this.accountBusy||!await this.requestConfirmation(setup?`Resend Setup Email?

New temporary credentials will be emailed to ${account.email}.`:`Send Password Reset?

A password reset code will be emailed to ${account.email}.`))return;
    if(this.accountBusy)return;
    this.accountBusy=true;
    this.authPost(`/api/accounts/${encodeURIComponent(account.role)}/${account.id}/${setup?'resend-setup':'send-reset'}`,{},"POST")
      .then(result=>this.toast(result.message))
      .catch(error=>this.toast(error.message,"error"))
      .finally(()=>{this.accountBusy=false;});
  };
  changeAccountStatus=async account=>{
    const updated={...account,status:account.status==="Active"?"Inactive":"Active"};
    if(this.accountBusy||!await this.confirmAccountStatus(updated))return;
    if(this.accountBusy)return;
    this.accountBusy=true;
    this.authPost(`/api/accounts/${encodeURIComponent(account.role)}/${account.id}`,{status:updated.status},"PATCH")
      .then(async result=>{this.toast(result.message);await this.reloadAccounts();if(this.state.role==="superadmin")await this.reloadSaDashboard();})
      .catch(error=>this.toast(error.message,"error")).finally(()=>{this.accountBusy=false;});
  };
  reloadSaDashboard=async()=>{
    if(this.monitoringBusy)return;
    this.monitoringBusy=true;
    this.setState({saLoading:true,saError:""});
    try{
      const response=await this.sessionFetch("/api/super-admin/dashboard",{headers:{Accept:"application/json"},credentials:"same-origin"});
      const body=await response.json();this.handleSessionResponse(response,body);
      if(!response.ok)throw new Error(body.message||"Unable to retrieve system performance information.");
      if(this.state.role==="superadmin")this.setState({saDashboard:body});
      }catch(error){this.setState({saError:"Unable to retrieve operational monitoring."});}
      finally{this.monitoringBusy=false;this.setState({saLoading:false});}
  };
  monitoringDetail=async id=>{
    try{const r=await this.sessionFetch('/api/super-admin/errors/'+id,{credentials:'same-origin',headers:{Accept:'application/json'}});
      const body=await r.json();this.handleSessionResponse(r,body);if(!r.ok)throw new Error(body.message||'Unable to load error.');
      this.setState({monitoringError:body.error});
    }catch(e){this.toast(e.message,'error');}
  };
  monitoringStatus=async(status)=>{
    if(!await this.requestConfirmation('Mark this error as '+status+'?',{title:'Update Error Status',confirmLabel:'Update'}))return;
    try{await this.authPost('/api/super-admin/errors/'+this.state.monitoringError.id,{status},'PATCH');
      this.setState({monitoringError:null});this.reloadSaDashboard();
    }catch(e){this.toast(e.message,'error');}
  };
  buildSaDashboard(){
    const h=React.createElement,d=this.state.saDashboard,e=this.state.monitoringError;
    if(!d)return h('div',{role:'status'},[h('p',null,this.state.saError||'Loading operational monitoring...'),btn('Retry',this.reloadSaDashboard)]);
    const bytes=v=>v==null?'Unavailable':(v/1048576).toFixed(1)+' MB';
    const duration=v=>v==null?'Unavailable':Math.floor(v/3600)+'h '+Math.floor(v%3600/60)+'m '+Math.floor(v%60)+'s';
    const points=d.rpm||[],latest=points.at(-1)?.requests,max=Math.max(4,Math.ceil(Math.max(0,...points.map(p=>p.requests??0))/4)*4);
    const segments=[];let current=[];
    points.forEach((p,i)=>{if(p.requests==null){if(current.length)segments.push(current);current=[];}else current.push([10+i*280/29,90-p.requests/max*80]);});if(current.length)segments.push(current);
    const chart=h('figure',{className:'monitor-chart'},[
      h('svg',{viewBox:'0 0 300 110',preserveAspectRatio:'none',role:'img','aria-label':'Requests per minute during the last 30 completed minutes. Gaps indicate unavailable measurements.'},
        [h('defs',null,h('linearGradient',{id:'rpm-fill',x1:0,y1:0,x2:0,y2:1},[h('stop',{offset:'0%',stopColor:'#2563eb',stopOpacity:0.18}),h('stop',{offset:'100%',stopColor:'#2563eb',stopOpacity:0})])),
         ...[0,1,2,3,4].map(i=>h('line',{key:'grid'+i,x1:10,x2:290,y1:10+i*20,y2:10+i*20,stroke:'#edf2fa',vectorEffect:'non-scaling-stroke'})),
         ...segments.filter(p=>p.length>1).map((p,i)=>h('polygon',{key:'fill'+i,points:[[p[0][0],90],...p,[p.at(-1)[0],90]].map(v=>v.join(',')).join(' '),fill:'url(#rpm-fill)'})),
         h('path',{d:'M10 10 V90 H290',fill:'none',stroke:'#cbd5e1',vectorEffect:'non-scaling-stroke'}),...segments.map((p,i)=>h('polyline',{key:i,points:p.map(v=>v.join(',')).join(' '),fill:'none',stroke:'#2563eb',strokeWidth:2,vectorEffect:'non-scaling-stroke'})),
         ...segments.flat().map((p,i)=>h('circle',{key:'p'+i,cx:p[0],cy:p[1],r:2,fill:'#1747e8'})),
         ...[0,1,2,3,4].map(i=>h('text',{key:'y'+i,x:1,y:12+i*20},String(Math.round(max*(4-i)/4)))),...[0,10,20,29].map(i=>h('text',{key:'x'+i,x:10+i*280/29,y:105,textAnchor:i===29?'end':'start'},points[i]?.time?new Date(points[i].time).toLocaleTimeString('en-PH',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hour12:false}):String(30-i)+'m ago'))]),
      h('figcaption',{className:'sa-note'},'Laravel requests/minute, including health checks. Missing samples are gaps.')]);
    const metric=(label,value,note,extra)=>h('article',{className:'monitor-summary',key:label},[h('div',null,label),h('strong',{style:label==='System Status'?{color:value==='Operational'?'#059669':value==='Down'?'#b91c1c':'#667085'}:undefined},value),note?h('p',{className:'sa-note'},note):null,extra]);
    const resource=(label,data)=>{
      const displayBytes=v=>label==='Storage Consumption'?(v==null?'Unavailable':v>=1e9?(v/1e9).toFixed(2)+' GB':v>=1e6?(v/1e6).toFixed(2)+' MB':(v/1e3).toFixed(1)+' KB'):bytes(v);
      const used=data?.used_bytes,limit=data?.limit_bytes,ratio=used!=null&&limit>0?used/limit*100:null;
      const high=ratio!=null&&ratio>=80;
      return h('article',{className:'monitor-resource'},[
        h('header',null,[h('h2',null,label),h('span',{className:'monitor-badge'+(ratio==null?' is-unknown':high?' is-high':'')},ratio==null?'Capacity unknown':ratio.toFixed(1)+'% '+(high?'High usage':'Normal usage'))]),
        h('strong',{className:'monitor-resource-value'},displayBytes(used)),h('p',{className:'sa-note'},data?.scope||'Measurement unavailable'),
        data?.database_bytes!=null?h('p',{className:'sa-note'},'Database: '+displayBytes(data.database_bytes)+' · Files: '+displayBytes(data.files_bytes)):null,
        h('div',{className:'monitor-meter-labels'},[h('span',null,'Used: '+displayBytes(used)),h('span',null,'Limit: '+displayBytes(limit))]),
        ratio==null?h('p',{className:'sa-note'},'Capacity unavailable'):h('div',{className:'monitor-meter',role:'progressbar','aria-label':label,'aria-valuemin':0,'aria-valuemax':100,'aria-valuenow':Math.min(100,Math.max(0,ratio))},h('span',{style:{width:Math.min(100,Math.max(0,ratio))+'%',background:high?'#f59e0b':'#2563eb'}})),
        h('footer',{className:'monitor-meter-labels'},[h('span',null,'Available: '+displayBytes(used!=null&&limit!=null?Math.max(0,limit-used):null)),h('span',null,'High usage threshold: 80%')])]);
    };
    return h('div',{className:'sa-dashboard monitor-dashboard'},[
      h('div',{className:'monitor-toolbar'},h('button',{type:'button',className:'monitor-refresh',onClick:this.reloadSaDashboard},'Refresh')),
      this.state.saError?h('p',{role:'alert'},'Refresh failed. Displayed measurements may be stale.'):null,
      h('div',{className:'monitor-summary-grid'},[
        metric('System Status',d.availability?.status||'Unavailable',d.availability?.source==='Better Stack'?'Better Stack; last check: '+(d.availability.observed_at?new Date(d.availability.observed_at).toLocaleString():'Unavailable'):'External availability monitoring'),
        ...(()=>{
          // Show uptime and downtime both as a percentage and as a duration.
          const av=d.availability||{},bs=av.source==='Better Stack',fmt=v=>v==null||!isFinite(v)?'Unavailable':duration(Math.round(v));
          let up=av.uptime_seconds,down=av.downtime_seconds,upPct=null,downPct=null;
          if(bs){
            upPct=av.uptime_percentage;
            if(upPct!=null){downPct=100-upPct;if(up==null&&down!=null&&down>0&&downPct>0){up=down*upPct/downPct;}}
          }else if(up!=null&&down!=null&&up+down>0){upPct=up/(up+down)*100;downPct=100-upPct;}
          const pct=v=>v==null?'Unavailable':v.toFixed(2)+'%',win=av.window||'Observed time, last 24 hours';
          return [
            // Hours first: how long the system was up or down. The percentage is the supporting detail.
            metric('System Uptime',up!=null?fmt(up):pct(upPct),null),
            metric('System Downtime',down!=null?fmt(down):pct(downPct),null),
          ];
        })(),
        metric('Requests Per Minute',!points.length?'Unavailable':(latest??0),'Last completed minute'+(points.length&&latest==null?' (no requests)':'')+(points.some(p=>p.requests!=null)?' (Peak: '+Math.max(...points.map(p=>p.requests??0))+' RPM)':''))]),
      h('div',{className:'monitor-resource-grid'},[resource('Storage Consumption',d.storage),resource('RAM Consumption',d.memory)]),
      h('section',{className:'sa-panel monitor-chart-panel'},[h('header',null,[h('h2',null,'Laravel Requests Per Minute'),h('span',{className:'sa-note'},'30-minute window')]),chart]),
      h('div',{className:'monitor-bottom-grid'},[
      h('section',{className:'sa-panel'},[h('h2',null,'Recent Error Logs'),
        h('p',{className:'sa-note'},'Latest 25 application errors. Messages are sanitized; server logs retain diagnostic details.'),
        d.errors===null?h('div',{className:'monitor-empty'},'Unavailable'):!d.errors.length?h('div',{className:'monitor-empty'},[h('span',{'aria-hidden':true,className:'monitor-check'},'✓'),h('strong',null,'No recorded errors.'),h('p',{className:'sa-note'},'No entries in the application error log.')]):
        this.recordTable('monitoring-errors',['Severity','Error Message','Affected Component','Date and Time','Status','Actions'],
          d.errors.map(log=>tr([td(log.severity),td(log.message),td(log.component),td(new Date(log.occurred_at.replace(' ','T')+'Z').toLocaleString()),td(log.status),td(btn('View Details',()=>this.monitoringDetail(log.id)))],log.id))),
        h('footer',{className:'sa-note monitor-log-footer'},'Log buffer: latest 25 entries')]),
      ]),
      e?h('dialog',{className:'monitor-error-dialog',ref:node=>{if(node&&!node.open)node.showModal();},onCancel:()=>this.setState({monitoringError:null}),'aria-label':'Error details'},[h('h2',null,'Error #'+e.id),h('p',null,e.message),h('p',null,e.component+' · '+e.severity+' · '+e.occurred_at+' UTC · '+e.status),
        ...['New','Acknowledged','Resolved'].map(status=>btn('Mark '+status,()=>this.monitoringStatus(status))),btn('Close',()=>this.setState({monitoringError:null}))]):null,
      h('p',{className:'sa-note'},'Updated '+new Date(d.measured_at).toLocaleString()+'. Refreshes every 30 seconds while visible. Availability is sampled; unobserved intervals are excluded.'),
    ]);
  }
  buildSaAdmins(){ return this.buildAdmManagers(); }
  loadSaRoles=async()=>{
    try{const scope=this.state.rolesScope||'all';const r=await this.sessionFetch('/api/role-permissions'+(scope==='all'?'':'?workspace_id='+encodeURIComponent(scope)),{credentials:'same-origin',headers:{Accept:'application/json'}});const body=await r.json();this.handleSessionResponse(r,body);if(!r.ok)throw new Error(body.message||'Unable to load permissions.');this.setState({rolesData:body,rolesError:''});}
    catch(e){this.setState({rolesError:e.message});}
  };
  changeRolesScope=e=>{this.setState({rolesScope:e.target.value,rolesRowError:{}},()=>this.loadSaRoles());};
  toggleRole=(module,role,allowed)=>async()=>{
    if(this.state.rolesBusy)return;
    {const d=this.state.rolesData||{},mod=(d.modules||[]).find(x=>x.key===module),scopeId=this.state.rolesScope||'all',who=scopeId==='all'?'all admins':((d.admins||[]).find(a=>String(a.workspace_id)===String(scopeId))?.name||'this admin')+"'s store";
     if(!await this.requestConfirmation('Turn '+(allowed?'ON ':'OFF ')+(mod?mod.label:module)+' for '+role.charAt(0).toUpperCase()+role.slice(1)+' ('+who+')? This takes effect immediately.',{title:allowed?'Turn On Access':'Turn Off Access',confirmLabel:allowed?'Turn On':'Turn Off',danger:!allowed}))return;}
    if(this.state.rolesBusy)return;this.setState({rolesBusy:true});
    try{const scope=this.state.rolesScope||'all';const token=(window.KITA_AUTH&&window.KITA_AUTH.csrfToken)||document.querySelector('meta[name="csrf-token"]')?.content||'';
      const r=await this.sessionFetch('/api/role-permissions',{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json','X-CSRF-TOKEN':token},body:JSON.stringify({module,role,allowed,...(scope==='all'?{}:{workspace_id:Number(scope)})})});
      const body=await r.json();this.handleSessionResponse(r,body);
      if(r.ok){this.setState({rolesData:{...this.state.rolesData,modules:body.modules},rolesBusy:false});this.toast(body.message);}
      else if(r.status===422&&body.blockers){this.setState({rolesBusy:false,rolesDialog:{subject:body.subject,reasons:body.blockers}});}
      else throw new Error(body.message||'Unable to save this change.');
    }catch(e){this.setState({rolesBusy:false});this.toast(e.message,'error');}
  };
  loadSaRecords=async(kind,filters)=>{
    this.setState({saRecordsError:'',saRecordsBusy:true});
    try { const query=kind==='audit'?'?'+new URLSearchParams(filters||this.state.auditFilters||{}):'';
      const r=await this.sessionFetch(kind==='audit'?'/api/super-admin/audit'+query:'/api/backups',{credentials:'same-origin',headers:{Accept:'application/json'}});
      const body=await r.json();this.handleSessionResponse(r,body);if(!r.ok)throw new Error(body.message||'Unable to load records.');
      this.setState(kind==='audit'?{saAuditData:body}:{saBackupData:body,saBackupTime:body.schedule,saBackupRetention:String(body.retention_days)});
    }catch(e){this.setState({saRecordsError:e.message});}finally{this.setState({saRecordsBusy:false});}
  };
  createSaBackup=async()=>{
    if(this.backupBusy)return;
    if(!await this.requestConfirmation('Create a database backup now?',{title:'Create Backup',confirmLabel:'Create Backup'}))return;
    if(this.backupBusy)return;this.backupBusy=true;this.setState({saBackupCreating:true,saRecordsError:''});
    try{await this.authPost('/api/backups',{});await this.loadSaRecords('backup');}
    catch(e){this.setState({saRecordsError:e.message});}finally{this.backupBusy=false;this.setState({saBackupCreating:false});}
  };
  saveSaBackupSettings=async()=>{
    if(this.state.saBackupSaving)return;
    if(!await this.requestConfirmation('Save the backup schedule ('+this.state.saBackupTime+') and keep backups for '+this.state.saBackupRetention+' day(s)?',{title:'Save Backup Settings',confirmLabel:'Save'}))return;
    if(this.state.saBackupSaving)return;
    this.setState({saBackupSaving:true,saRecordsError:'',saBackupMessage:''});
    try{
      await this.authPost('/api/backups/settings',{schedule:this.state.saBackupTime,retention_days:Number(this.state.saBackupRetention)},'PATCH');
      await this.loadSaRecords('backup');
      this.setState({saBackupMessage:'Backup settings saved.'});
    }catch(e){this.setState({saRecordsError:e.message});}
    finally{this.setState({saBackupSaving:false});}
  };
  buildSaBackup(){const h=React.createElement,d=this.state.saBackupData;
    const when=value=>new Date(value).toLocaleString('en-US',{timeZone:d.timezone,month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
    const size=bytes=>(bytes/1048576).toFixed(2)+' MB';
    const card=(label,value,note,warn)=>h('div',{key:label,className:'backup-card'},[h('span',{key:'l'},label),h('strong',{key:'v'},value),h('small',{key:'n',className:warn?'is-warning':''},note)]);
    let cards=null;
    if(d){
      const last=d.backups[0],now=new Date().toLocaleTimeString('en-GB',{timeZone:d.timezone,hour:'2-digit',minute:'2-digit'});
      const [hour,minute]=d.schedule.split(':').map(Number),clock=((hour%12)||12)+':'+String(minute).padStart(2,'0')+(hour<12?' AM':' PM');
      cards=h('div',{className:'backup-cards'},[
        card('Last backup',last?when(last.created_at):'None yet',last?size(last.bytes)+', encrypted':'Create your first backup'),
        card('Automatic backup','Daily, '+clock,'Next: '+(d.schedule>now?'today':'tomorrow')+' ('+d.timezone+'), if the server is awake'),
        card('Server storage','Temporary','May be cleared on every redeploy',true),
      ]);
    }
    return h('section',{className:'backup-page'},[
      cards,
      d?h('div',{key:'settings',className:'sa-panel'},[
        h('h2',{key:'t'},'Schedule settings'),
        h('div',{key:'f',className:'backup-settings'},[
          h('label',{key:'time'},['Daily time ('+d.timezone+')',h('input',{type:'time',value:this.state.saBackupTime??d.schedule,onChange:e=>this.setState({saBackupTime:e.target.value})})]),
          h('label',{key:'retention'},['Keep for days (1–365)',h('input',{type:'number',min:1,max:365,step:1,value:this.state.saBackupRetention??String(d.retention_days),onChange:e=>this.setState({saBackupRetention:e.target.value})})]),
          h('button',{key:'save',type:'button',className:'kita-button',disabled:this.state.saBackupSaving,onClick:this.saveSaBackupSettings},this.state.saBackupSaving?'Saving...':'Save settings')
        ]),
        this.state.saBackupMessage?h('p',{key:'m',role:'status'},this.state.saBackupMessage):null,
      ]):null,
      h('p',{key:'warn',className:'backup-warning',role:'note'},'Download each backup and keep it safe. Server copies can be lost when the service restarts or redeploys. Restoring needs the matching application version and encryption key, and is done by the server operator.'),
      h('div',{key:'history',className:'sa-panel'},[
        h('div',{key:'head',className:'backup-head'},[h('h2',{key:'t'},'Backup history'),h('div',{key:'a',className:'backup-actions'},[btn('Refresh',()=>this.loadSaRecords('backup')),h('button',{key:'c',type:'button',className:'kita-button kita-button--primary',style:{background:COLORS.brand,color:'#fff',border:'none'},disabled:this.state.saBackupCreating,onClick:this.createSaBackup},this.state.saBackupCreating?'Creating backup...':'Create backup')])]),
        this.state.saRecordsError?h('p',{key:'e',role:'alert'},this.state.saRecordsError):null,
        d?this.recordTable('sa-backups',['Created','Size','Type','Actions'],d.backups.map(b=>tr([td(when(b.created_at)),td(size(b.bytes)),td(b.type==='scheduled'?'Scheduled':'Manual'),td(h('a',{className:'kita-button kita-button--ghost',href:'/api/backups/'+encodeURIComponent(b.id)+'/download','aria-label':'Download encrypted backup from '+when(b.created_at)},'Download'))],b.id))):h('p',{key:'none'},'Open or refresh to load backups.'),
      ]),
    ]);
  }
  loadAuditLog=async(range)=>{
    const f=range||this.state.auditLogRange||{};
    this.setState({auditLogLoading:true,auditLogError:''});
    try{
      const response=await this.sessionFetch('/api/audit-logs?'+new URLSearchParams(Object.entries(f).filter(([,v])=>v)),{headers:{Accept:'application/json'},credentials:'same-origin',cache:'no-store'});
      const body=await response.json();if(!response.ok)throw new Error(body.message||'Could not load the audit log.');
      this.setState({auditLogData:body.events||[],auditLogLoading:false});
    }catch(error){this.setState({auditLogLoading:false,auditLogError:error.message});}
  };
  // Managers see what cashiers did; admins see managers and cashiers. Only user, timestamp and activity are shown.
  buildAuditLog(){
    const h=React.createElement,s=this.state,range=s.auditLogRange||{},events=s.auditLogData||[];
    const when=value=>{const date=new Date(String(value).replace(' ','T')+'Z');return isNaN(date)?String(value):date.toLocaleString('en-US',{timeZone:'Asia/Manila',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});};
    const setRange=key=>e=>{const next={...range,[key]:e.target.value};this.setState({auditLogRange:next});this.loadAuditLog(next);};
    return h('div',null,[
      moduleTitle('Audit Log'),
      h('p',{key:'p',className:'inventory-help'},s.role==='admin'?'Activity of managers and cashiers. Latest 1,000 matching entries, shown in Asia/Manila time.':'Activity of cashiers. Latest 1,000 matching entries, shown in Asia/Manila time.'),
      h('div',{key:'f',style:{display:'flex',gap:16,flexWrap:'wrap',margin:'12px 0'}},['from','to'].map(key=>h('label',{key},[key==='from'?'From':'To',h('input',{type:'date',value:range[key]||'',onChange:setRange(key)})]))),
      s.auditLogError?h('div',{key:'e',role:'alert',className:'alert'},s.auditLogError):null,
      this.recordTable('audit-log',['User','Timestamp','Activity'],events.map((e,i)=>tr([td(e.user),td(when(e.ts)),td(e.activity)],i)),{emptyMessage:s.auditLogLoading?'Loading…':'No activity found.'}),
    ]);
  }
  buildSaAudit(){const h=React.createElement,d=this.state.saAuditData,f=this.state.auditFilters||{};
    const apply=next=>{this.setState({auditFilters:next});this.loadSaRecords('audit',next);};
    const when=value=>new Date(value.replace(' ','T')+'Z').toLocaleString('en-US',{timeZone:'Asia/Manila',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
    const notes={403:'This account is not allowed to do that. Nothing was changed.',404:'The record was not found. Nothing was changed.',409:'It conflicts with a newer change. Refresh and try again.',419:'The session had expired. Sign in again.',422:'Some details were not valid, so nothing was saved.',429:'Too many attempts. Wait a moment and try again.'};
    const result=status=>status<400?h('span',{className:'audit-result is-success'},'Success'):h('span',{className:'audit-result is-failed'},'Failed');
    const what=event=>h('div',null,[h('div',{key:'a'},auditActionLabel(event.action)),event.status<400?null:h('small',{key:'n',className:'audit-note'},notes[event.status]||(event.status>=500?'A system error stopped this. Check whether the change was saved.':'The request was not completed.'))]);
    const severity=event=>{const level=auditSeverity(event.action,event.status);return h('span',{className:'audit-result '+({High:'is-failed',Medium:'is-blocked',Low:'is-success'})[level]},level);};
    return h('section',{className:'backup-page'},[
      h('div',{key:'filters',className:'sa-panel'},[
        h('p',{key:'p',className:'audit-intro'},'Your administrative actions. Latest 100 matching events, shown in Asia/Manila time.'),
        h('div',{key:'r',className:'inventory-view-tabs','aria-label':'Result'},[['','All'],['success','Success'],['failure','Failed']].map(([value,label])=>h('button',{key:label,type:'button',className:'kita-button kita-button--'+((f.result||'')===value?'primary':'ghost'),'data-action-tone':(f.result||'')===value?'blue':'outline','aria-pressed':(f.result||'')===value,onClick:()=>apply({...f,result:value})},label))),
        h('div',{key:'d',className:'backup-settings'},[
          ...['from','to'].map(key=>h('label',{key},[key==='from'?'From':'To',h('input',{type:'date',value:f[key]||'',onChange:e=>this.setState({auditFilters:{...f,[key]:e.target.value}})})])),
          h('button',{key:'apply',type:'button',className:'kita-button kita-button--primary',style:{background:COLORS.brand,color:'#fff',border:'none'},onClick:()=>this.loadSaRecords('audit')},'Apply dates'),
          btn('Clear',()=>apply({})),
        ]),
      ]),
      h('div',{key:'list',className:'sa-panel'},[
        this.state.saRecordsError?h('p',{key:'e',role:'alert'},this.state.saRecordsError):null,
        d?this.recordTable('sa-audit',['Date and Time','Actor','Action','Result','Severity'],d.events.map(e=>tr([td(when(e.occurred_at)),td(d.actor),td(what(e)),td(result(e.status)),td(severity(e))],e.id))):h('p',{key:'none'},'Open or refresh to load audit logs.'),
      ]),
    ]);
  }
  buildSaRoles(){
    const h=React.createElement,d=this.state.rolesData,dlg=this.state.rolesDialog,closeDlg=()=>this.setState({rolesDialog:null});
    const cap=x=>x.charAt(0).toUpperCase()+x.slice(1),tab=this.state.rolesTab||'admin';
    const tabIntro={admin:'What the Admin can do in the selected store.',manager:'What the Manager can do in the selected store.',cashier:'What the Cashier can do in the selected store.'};
    const groups=[['Sales',['checkout','refunds']],['Purchasing',['item_requests','purchase_orders','receiving']],['Inventory',['inventory_adjustments']],['Store tools',['promotions','analytics','approvals']],['Accounts',['manager_accounts','cashier_accounts']]];
    const desc={checkout:'Ring up sales and take payments.',refunds:'Refund, void or exchange a sale with manager approval.',item_requests:'Create purchase requests (Admin approves them).',purchase_orders:'Add items to purchase orders and plan deliveries.',receiving:'Receive deliveries and add them to stock.',inventory_adjustments:'Submit stock adjustments (Admin approves them).',promotions:'Create and end promotions.',analytics:'Open the Reports screens.',approvals:'Approve budget requests and stock receipts.',manager_accounts:'Create and manage Manager accounts.',cashier_accounts:'Create and manage Cashier accounts.'};
    if(!d)return h('div',null,[moduleTitle('Roles & Permissions'),this.state.rolesError?h('p',{role:'alert'},this.state.rolesError):h('p',null,'Loading permissions...')]);
    return h('div',null,[moduleTitle('Roles & Permissions'),
      h('section',{className:'roles-scope'},[
        h('label',{htmlFor:'roles-scope-select'},'Apply changes to'),
        h('div',{className:'roles-scope-select'},h('select',{id:'roles-scope-select',value:this.state.rolesScope||'all',onChange:this.changeRolesScope},[h('option',{key:'all',value:'all'},'All admins (default for everyone)'),...d.admins.map(a=>h('option',{key:a.workspace_id,value:String(a.workspace_id)},a.name+' — '+a.workspace))])),
        h('p',null,(this.state.rolesScope||'all')==='all'?'These switches are the default for every admin. An admin with their own setting keeps it.':'These switches apply only to the Manager and Cashier accounts of the selected admin. Other admins are not affected.')]),
      h('div',{key:'tabs',className:'roles-tabs',role:'tablist','aria-label':'Role'},d.roles.map(r=>h('div',{key:r,role:'tab','aria-selected':r===tab,tabIndex:0,className:'roles-tab'+(r===tab?' active':''),onClick:()=>this.setState({rolesTab:r}),onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();this.setState({rolesTab:r});}}},cap(r)))),
      h('p',{key:'sub',className:'roles-sub'},tabIntro[tab]||''),
      ...groups.map(g=>{const mods=d.modules.filter(m=>g[1].includes(m.key)&&m.cells[tab]&&m.cells[tab].applicable);if(!mods.length)return null;
        return h('section',{key:g[0],className:'roles-group'},[h('h3',{key:'t'},g[0]),h('div',{key:'l',className:'roles-list'},mods.map(m=>{const c=m.cells[tab];const why=(m.blockers&&m.blockers[tab]||[])[0];const on=!!c.allowed;
          return h('div',{key:m.key,className:'roles-item'},[
            h('div',{key:'i',className:'roles-info'},[h('strong',{key:'n'},m.label),h('span',{key:'d'},desc[m.key]||''),why?h('span',{key:'w',className:'roles-lock'},'Locked: '+why.split('. ')[0].replace(/\.$/,'')+'.'):null]),
            h('div',{key:'s',className:'roles-state'},[h('span',{key:'t',className:on?'on':'off'},on?'On':'Off'),h('div',{key:'sw',role:'switch','aria-checked':on,'aria-label':m.label+' for '+tab,'aria-disabled':!c.editable||!!this.state.rolesBusy,tabIndex:c.editable?0:-1,className:'roles-switch'+(on?' on':'')+(why?' locked':''),
              onClick:c.editable?this.toggleRole(m.key,tab,!on):undefined,onKeyDown:e=>{if(c.editable&&(e.key==='Enter'||e.key===' ')){e.preventDefault();this.toggleRole(m.key,tab,!on)();}}},h('div',{className:'roles-knob'}))])]);}))]);}),
      dlg?h('div',{className:'cash-modal-backdrop',onKeyDown:e=>{if(e.key==='Escape'||e.key==='Enter')closeDlg();}},h('div',{role:'alertdialog','aria-modal':true,'aria-labelledby':'roles-dialog-title','aria-describedby':'roles-dialog-body',className:'cash-modal roles-dialog'},[
        h('h3',{key:'t',id:'roles-dialog-title'},'Cannot turn this off'),
        h('div',{key:'b',id:'roles-dialog-body',className:'cash-modal-body'},[h('p',{key:'s'},h('strong',null,dlg.subject)),h('ul',{key:'l'},dlg.reasons.map(x=>h('li',{key:x},x)))]),
        h('div',{key:'a',className:'cash-modal-actions'},h('button',{type:'button',className:'primary-button',autoFocus:true,onClick:closeDlg},'OK'))])):null]);
  }

  renderVals(){
    const h=React.createElement;
    const s=this.state; const data=s.data;
    const showPortalSelect=s.authStep==="portal", showLogin=s.authStep==="login", showOtp=s.authStep==="otp", showApp=s.authStep==="in";
    const portalMeta={
      cashier:{label:"Cashier",desc:"Checkout & Sales",icon:"C",bg:"#eaf0ff",fg:"#1747e8"},
      manager:{label:"Manager",desc:"Inventory & Purchasing",icon:"M",bg:"#eaf1ff",fg:"#2563eb"},
      admin:{label:"Admin",desc:"Store Oversight & Approvals",icon:"A",bg:"#f2eafe",fg:"#7c3aed"},
      superadmin:{label:"Super Admin",desc:"System Administration",icon:"S",bg:"#fdf3dc",fg:"#92620a"},
    };
    const activePortal=portalMeta[s.pendingRole]||portalMeta.cashier;
    const navMap={
      cashier:[{label:null,items:[{key:"cashDashboard",label:"Dashboard"},{key:"pos",label:"Checkout"},{key:"refunds",label:"Refunds, Exchanges & Voids"},{key:"shift",label:"Shift"}]}],
      manager:[{label:"OPERATIONS",items:[{key:"mgrDashboard",label:"Dashboard"},{key:"pos",label:"Checkout"},{key:"cashDrawers",label:"Cash Drawer Shifts"}]},
        {label:"PURCHASING",items:[{key:"mgrRequestView",label:"Purchasing"},{key:"mgrPO",label:"Receiving"}]},
        {label:"INVENTORY",items:[{key:"mgrInventory",label:"Inventory"},{key:"mgrCategories",label:"Categories / Brands"},{key:"mgrRegistration",label:"Product Registration"},{key:"archive",label:"Archive"}]},
        {label:"REPORTS",items:[{key:"admReports",label:"Reports"}]},
        {label:"TEAM & PROMOTIONS",items:[{key:"mgrCashiers",label:"Cashier Accounts"},{key:"mgrPromotions",label:"Promotions"},{key:"mgrSupplier",label:"Suppliers"},{key:"auditLog",label:"Audit Log"}]}],
      admin:[{label:null,items:[{key:"admDashboard",label:"Dashboard"}]},
        {label:"PURCHASING",items:[{key:"admPurchasedOrders",label:"Purchasing"},{key:"admReceivingApprovals",label:"Receiving History"}]},
        {label:"CONTROLS",items:[{key:"mgrCategories",label:"Categories / Brands"},{key:"mgrRegistration",label:"Product Registration"},{key:"mgrInventory",label:"Inventory"},{key:"admInventoryApprovals",label:"Inventory Adjustment Approvals"},{key:"admSuppliers",label:"Suppliers"},{key:"admReports",label:"Reports"},{key:"archive",label:"Archive"}]},
        {label:"ADMIN",items:[{key:"admManagers",label:"Account Management"},{key:"admNotifications",label:"Notifications"},{key:"auditLog",label:"Audit Log"}]}],
      superadmin:[{label:null,items:[{key:"saDashboard",label:"Dashboard"},{key:"saAdmins",label:"Account Management"},{key:"saRoles",label:"Roles & Permissions"},{key:"saBackup",label:"Database Backup"},{key:"saAudit",label:"Audit Logs"}]}],
    };
    const navScreen=['admForwarded','admDisapproved'].includes(s.screen)?'admPurchasedOrders':s.role==='admin'&&s.screen==='purchaseOrders'?'admPurchasedOrders':['mgrRequest','purchaseOrders'].includes(s.screen)&&s.role==='manager'?'mgrRequestView':s.screen==='mgrPurchaseHistory'?'mgrPO':s.screen;
    const perms=(s.data&&s.data.PERMISSIONS)||{},navHidden=key=>(key==='pos'&&perms.checkout===false)||(key==='refunds'&&perms.refunds===false)||(key==='admReports'&&perms.analytics===false)||(key==='mgrPO'&&perms.receiving===false)||(key==='admInventoryApprovals'&&perms.inventory_adjustments===false)||(['mgrRequestView','admPurchasedOrders'].includes(key)&&perms.item_requests===false&&perms.purchase_orders===false)||(key==='mgrPromotions'&&perms.promotions===false)||(key==='mgrCashiers'&&perms.cashier_accounts===false)||(key==='admManagers'&&perms.cashier_accounts===false&&perms.manager_accounts===false);
    const navGroups=(navMap[s.role]||[]).map(g=>({label:g.label,items:g.items.filter(it=>!navHidden(it.key)).map(it=>({key:it.key,label:it.label,icon:navigationIcon(it.key),go:this.goScreen(it.key),className:navScreen===it.key?"nav-item nav-item--active":"nav-item",current:navScreen===it.key?"page":undefined,
      style:{padding:"9px 12px",borderRadius:8,fontSize:13,fontWeight:600,cursor:"pointer",marginBottom:2,background:navScreen===it.key?"rgba(255,255,255,0.14)":"transparent"}}))}));
    const titles={purchaseOrders:"Purchase Orders",supplierAccounts:"Supplier Balances",pos:"Checkout",refunds:"Refunds, Exchanges & Voids",shift:"Shift",cashDashboard:"Dashboard",mgrDashboard:"Dashboard",mgrRequest:"Create Purchase Request",mgrRequestView:"Purchase Requests",mgrPurchaseHistory:"Receiving History",mgrPO:"Stock Receiving",
      cashDrawers:"Cash Drawer Shifts",mgrInventory:"Inventory",mgrCategories:"Categories / Brands",mgrRegistration:"Product Registration",mgrCashiers:"Cashier Accounts",mgrPromotions:"Promotions",mgrSupplier:"Suppliers",archive:"Archive",
      admDashboard:"Dashboard",admPurchasedOrders:"Purchase Requests",admForwarded:"Purchase Requests",admDisapproved:"Purchase Requests",
      admReceivingApprovals:"Receiving History",admInventoryApprovals:"Inventory Adjustment Approvals",admSuppliers:"Suppliers",admReports:"Reports",admManagers:"Account Management",admNotifications:"Notifications",auditLog:"Audit Log",
      saDashboard:"Dashboard",saAdmins:"Account Management",saRoles:"Roles & Permissions",saBackup:"Database Backup",saAudit:"Audit Logs"};
    let activeScreen=null;
    if(data || s.role==="superadmin"){
      const map={pos:()=>this.buildPos(), refunds:()=>this.buildRefunds(), shift:()=>this.buildShift(),
        cashDrawers:()=>this.buildCashDrawerHistory(),purchaseOrders:()=>this.buildPurchaseOrderWorkspace(), supplierAccounts:()=>this.buildSupplierAccounts(), mgrDashboard:()=>this.buildMgrDashboard(), mgrRequest:()=>this.buildMgrRequest(), mgrRequestView:()=>this.buildPurchaseRequests(), mgrPurchaseHistory:()=>this.buildPurchaseHistory(), mgrPO:()=>this.buildMgrPO(),
        mgrInventory:()=>this.buildMgrInventory(), mgrCategories:()=>this.buildMgrCategories(), mgrRegistration:()=>this.buildMgrRegistration(), mgrCashiers:()=>this.buildMgrCashiers(), mgrPromotions:()=>this.buildMgrPromotions(), mgrSupplier:()=>this.buildMgrSupplier(), archive:()=>this.buildArchive(),
        admDashboard:()=>this.buildAdmDashboard(), cashDashboard:()=>this.buildCashierDashboard(), admPurchasedOrders:()=>this.buildAdmPurchasedOrders(), admForwarded:()=>this.buildAdmForwarded(), admDisapproved:()=>this.buildAdmDisapproved(),
        admReceivingApprovals:()=>this.buildAdmReceivingApprovals(), admInventoryApprovals:()=>this.buildAdmInventoryApprovals(), admSuppliers:()=>this.buildAdmSuppliers(), admReports:()=>this.buildAdmReports(),
        auditLog:()=>this.buildAuditLog(), admManagers:()=>this.buildAdmManagers(), admNotifications:()=>this.buildAdmNotifications(),
        saDashboard:()=>this.buildSaDashboard(), saAdmins:()=>this.buildSaAdmins(), saRoles:()=>this.buildSaRoles(), saBackup:()=>this.buildSaBackup(),saAudit:()=>this.buildSaAudit()};
      activeScreen = map[s.screen] ? map[s.screen]() : null;
      const tabsFor=s.role==='manager'
        ?(['mgrRequest','mgrRequestView','purchaseOrders'].includes(s.screen)?[['mgrRequest','Create Purchase Request'],['mgrRequestView','Purchase Requests'],['purchaseOrders','Purchase Orders']]:['mgrPO','mgrPurchaseHistory'].includes(s.screen)?[['mgrPO','Stock Receiving'],['mgrPurchaseHistory','Receiving History']]:null)
        :s.role==='admin'&&['admPurchasedOrders','admForwarded','admDisapproved','purchaseOrders'].includes(s.screen)?[['admPurchasedOrders','Purchase Requests'],['purchaseOrders','Purchase Orders']]:null;
      if(activeScreen&&tabsFor){const cur=['admForwarded','admDisapproved'].includes(s.screen)?'admPurchasedOrders':s.screen;
        activeScreen=React.createElement('div',null,[React.createElement('div',{key:'section-tabs',className:'inventory-view-tabs section-tabs','aria-label':'Section views'},tabsFor.map(([key,label])=>React.createElement('button',{key,type:'button',className:'kita-button kita-button--'+(cur===key?'primary':'ghost'),'data-action-tone':cur===key?'blue':'outline','aria-pressed':cur===key,onClick:this.goScreen(key)},label))),React.createElement('div',{key:'section-body'},activeScreen)]);}
    }

    return {
      sidebarClass:s.sidebarOpen?"sidebar sidebar--open":"sidebar",sidebarOpen:s.sidebarOpen,toggleSidebar:this.toggleSidebar,closeSidebar:this.closeSidebar,onShellKeyDown:this.onShellKeyDown,
      dataLoading:((s.pendingLoads||0)>0&&!s.data)||(!!s.purchaseLoading&&["purchaseOrders","mgrRequest","mgrRequestView","mgrPurchaseHistory","mgrPO","mgrSupplier","admSuppliers","admPurchasedOrders","admForwarded","admDisapproved","admReceivingApprovals"].includes(s.screen))||!!s.supplierAccountsLoading||!!s.workflowLoading||!!s.inventoryHistoryLoading||!!s.loginPending||!!s.registrationSaving||s.paymentState==="processing",
      dataLoadingLabel:s.purchaseLoading?"Loading purchase records...":"Loading your workspace data...",dataError:s.dataError,activePortalColor:activePortal.fg,activePortalBg:activePortal.bg,activePortalIcon:activePortal.icon,activePortalLabel:activePortal.label,activePortalDesc:activePortal.desc,backToPortalSelect:this.backToPortalSelect,
      showLogin,showOtp,showApp,loginUsername:s.loginUsername,onUsernameChange:this.onUsernameChange,loginPassword:s.loginPassword,onPasswordChange:this.onPasswordChange,
      loginPasswordType:s.loginPasswordShown?"text":"password",loginPasswordShown:s.loginPasswordShown?"true":"false",loginPasswordToggleLabel:s.loginPasswordShown?"Hide password":"Show password",toggleLoginPassword:this.toggleLoginPassword,
      backToLogin:this.backToPortalSelect,otpEmail:s.otpEmail,otpCode:s.otpCode,onOtpChange:this.onOtpChange,verifyOtp:this.verifyOtp,
      loginIdentifierLabel:"Email",loginIdentifierPlaceholder:"name@example.com",showPasswordInput:true,
      loginPending:s.loginPending,loginButtonLabel:s.loginPending?"Signing in...":"Sign In",otpButtonLabel:s.loginPending?"Verifying...":"Verify OTP",loginError:s.loginError,loginLocked:s.loginLocked,doLogin:this.doLogin,onLoginKeyDown:this.onLoginKeyDown,
      appShellClass:s.sidebarOpen&&s.compactNavigation?"app-shell app-shell--drawer-open":"app-shell",
      navigationInert:s.sidebarOpen&&s.compactNavigation?"":undefined,
      navigationHidden:s.sidebarOpen&&s.compactNavigation?true:undefined,
      role:s.role,currentUserName:this.currentUser().name,roleIcon:(portalMeta[s.role]||portalMeta.cashier).icon,roleLabel:(portalMeta[s.role]||portalMeta.cashier).label,logout:this.logout,navGroups,screenTitle:titles[s.screen]||"",screenGroup:(navGroups.find(g=>g.items.some(item=>item.key===navScreen))?.label)||"Workspace",
      showWorkspaceSwitch:s.role==='admin'&&(s.assignedWorkspaces||[]).length>1,workspaceOptions:(s.assignedWorkspaces||[]).map(w=>({id:w.id,name:w.name.replace(/ workspace$/i,''),selected:Number(w.id)===Number(s.currentWorkspace)})),selectWorkspace:this.selectWorkspace,
      showMgrBell:!!s.role, toggleMgrNotif:this.toggleMgrNotif, mgrNotifOpen:s.mgrNotifOpen,
      mgrNotifUnreadCount: s.notificationUnread || null,
      mgrNotifEmpty: !s.notificationLoading&&!s.notificationError&&(s.mgrNotificationsLocal||[]).length===0,
      notificationLoading:!!s.notificationLoading,notificationError:s.notificationError,notificationHasMore:!!s.notificationNext,
      markAllNotifications:this.markAllNotifications,loadMoreNotifications:this.loadMoreNotifications,retryNotifications:this.retryNotifications,closeNotifications:this.closeNotifications,
      mgrNotifItems: (s.mgrNotificationsLocal||[]).map(n=>({
        type:n.type, message:n.message, onClick:this.openMgrNotification(n),time:n.created_at||'',className:n.read_at?'notif-item':'notif-item notif-item--unread',
        priorityColor: n.priority==="Critical"?"#dc2626":n.priority==="Standard"?"#92620a":"#2563eb",
        style:{padding:"10px 14px",borderBottom:"1px solid #eef1f6",cursor:"pointer",background:n.read_at?"#fff":"#f8faff"},
      })),
      toastWrapStyle:{position:"fixed",top:16,right:16,zIndex:100,display:"flex",flexDirection:"column"},toasts:s.toasts,
      activeScreen:React.createElement(React.Fragment,null,activeScreen,this.buildRowView(),this.buildClosedShift(),this.buildConfirmation()),
    };
  }
}
