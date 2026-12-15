const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const ctx=vm.createContext({React:{createElement:(type,props,...children)=>({type,props,children})},DCLogic:class{setState(p){Object.assign(this.state,typeof p==='function'?p(this.state):p)}},window:{},URLSearchParams});
vm.runInContext(fs.readFileSync('public/app.js','utf8')+';globalThis.App=Component;',ctx);
const app=new ctx.App();
const nodes=n=>!n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):[n,...nodes(n.children)];
Object.assign(app.state,{data:{PRODUCTS:[],CATEGORIES:[],SUPPLIERS:[],BRANDS:[],SUBCATEGORIES:[]},tableViews:{},role:'manager'});
app.subcategoriesFor=()=>[];app.recordTable=(_k,headers)=>({type:'table',children:headers});
for(const [type,first] of [['cashier_performance','Cashier'],['manager_performance','Manager'],['payments','Transaction No.'],['voided_sales','Transaction No.'],['exchanged_sales','Transaction No.'],['write_offs','Reference'],['disposals','Reference']]){
  app.state.reportFilters={type};
  const tree=nodes(app.buildAdmReports());
  assert(tree.some(n=>n.type==='option'&&n.props.value===type),type+' is a report type');
  assert.deepEqual(tree.filter(n=>n.type==='select').map(n=>n.props['aria-label']),type==='payments'?['Report type','Payment mode']:['Report type'],'Only the report type dropdown (and payment mode for payments)');
  assert.equal(nodes(app.buildAdmReports()).find(n=>n.type==='table').children[0],first);
}
console.log('Cashier and manager performance are report types.');
