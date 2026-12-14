const fs=require('fs'),vm=require('vm'),assert=require('assert');
const store=new Map();
const sessionStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({React:{createElement:()=>({})},DCLogic:class{setState(p,done){Object.assign(this.state,typeof p==='function'?p(this.state):p);done?.()}},window:{sessionStorage},setInterval:()=>0,clearInterval:()=>{},document:{}});
vm.runInContext(fs.readFileSync('public/app.js','utf8')+';globalThis.App=Component;',ctx);
const open=(role,email)=>{
  const app=new ctx.App(),loaded=[];
  for(const name of ['reloadNotifications','reloadCatalog','loadCashShift','loadCashShiftHistory','reloadPurchasing','reloadSaDashboard','loadInventoryWorkflows','reloadAccounts','loadSaRecords','loadSaRoles','loadSupplierAccounts'])app[name]=(...args)=>{loaded.push(name);return Promise.resolve();};
  app.enterApp(role,null,{name:'Tester',email,role});
  return {app,loaded};
};
const visit=(role,email,state)=>{const {app}=open(role,email);app.setState(state);app.saveView();return open(role,email);};

for(const [role,screen,home] of [['cashier','shift','pos'],['manager','purchaseOrders','mgrDashboard'],['admin','admSuppliers','admDashboard'],['superadmin','saAudit','saDashboard']]){
  store.clear();
  assert.strictEqual(open(role,role+'@example.test').app.state.screen,home,role+' starts on the dashboard');
  assert.strictEqual(visit(role,role+'@example.test',{screen}).app.state.screen,screen,role+' stays on the module after a reload');
}

store.clear();
let result=visit('manager','m@example.test',{screen:'mgrPO',receivingTab:'history'});
assert.strictEqual(result.app.state.receivingTab,'history','The tab inside a module is kept');
result=visit('manager','m@example.test',{screen:'purchaseOrders'});
assert(result.loaded.includes('reloadPurchasing'),'The restored module loads its records');

assert.strictEqual(open('manager','other@example.test').app.state.screen,'mgrDashboard','Another account does not inherit the view');
store.set('kita.view',JSON.stringify({user:'c@example.test',screen:'saAudit',tabs:{}}));
assert.strictEqual(open('cashier','c@example.test').app.state.screen,'pos','A screen outside the role is ignored');
store.set('kita.view','not json');
assert.strictEqual(open('cashier','c@example.test').app.state.screen,'pos','A damaged entry is ignored');
result=open('manager','m@example.test');result.app.forgetView();
assert.strictEqual(store.size,0,'Logout clears the saved view');
console.log('Reload keeps the module and tab for every role.');
