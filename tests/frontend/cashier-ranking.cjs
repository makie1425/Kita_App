const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const ctx=vm.createContext({React:{createElement:(type,props,...children)=>({type,props,children})},DCLogic:class{setState(p){Object.assign(this.state,typeof p==='function'?p(this.state):p)}},window:{},URLSearchParams,setTimeout:()=>{}});
vm.runInContext(fs.readFileSync('public/app.js','utf8')+';globalThis.App=Component;',ctx);
const app=new ctx.App();
const nodes=n=>!n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):[n,...nodes(n.children)];
const text=n=>n==null?'':typeof n!=='object'?String(n):Array.isArray(n)?n.map(text).join(' '):text(n.children);
const range='2026-12-01 to 2026-12-31';
const row=(cashier,transactions,net)=>({cashier,transactions,net,average:transactions?net/transactions:0,voids:0});
app.state.cashierRanking={range,loading:false,rows:[row('Idle',0,0),row('Ana',5,100),row('Ben',9,300),row('Cy',2,100)]};
const table=nodes(app.buildCashierRanking({range})).find(n=>n.type==='table'||(Array.isArray(n.children)&&n.children[0]==='Rank'));
const body=text(app.buildCashierRanking({range}));
const order=['Ben','Ana','Cy','Idle'].map(n=>body.indexOf(n));
assert(order.every((v,i)=>v>=0&&(i===0||v>order[i-1])),'Ranked by net sales, then transactions');
assert(body.includes('#1')&&body.includes('#2')&&!body.includes('#3')&&!body.includes('#4'),'Equal net sales share a rank; idle cashiers are not ranked');
// A different period shows loading until fetched.
assert(text(app.buildCashierRanking({range:'2027-01-01'})).includes('Loading cashier performance'));
console.log('Dashboard ranks cashiers by net sales.');
