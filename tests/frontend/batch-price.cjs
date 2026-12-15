const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const ctx=vm.createContext({React:{createElement:(type,props,...children)=>({type,props,children})},DCLogic:class{setState(p){Object.assign(this.state,typeof p==='function'?p(this.state):p)}},window:{}});
vm.runInContext(fs.readFileSync('public/app.js','utf8')+';globalThis.App=Component;',ctx);
const app=new ctx.App();
const nodes=n=>!n||typeof n!=='object'?[]:Array.isArray(n)?n.flatMap(nodes):[n,...nodes(n.children)];
const text=n=>n==null?'':typeof n==='string'?n:Array.isArray(n)?n.map(text).join(' '):text(n.children);
const product={id:1,name:'Coke',category:'Beverages',status:'Active',stockUnit:'Bottle',sellableStock:5,stockOnHand:5,price:20,productPrice:20,priceRunQty:2,barcodeStatus:'Scanned'};
Object.assign(app.state,{invTab:'categories',data:{PRODUCTS:[product],PRODUCT_BATCHES:[
  {id:10,productId:1,receivedDate:'2026-12-01',quantityRemaining:2,unitCost:15,sellingPrice:20,productPrice:20},
  {id:11,productId:1,receivedDate:'2026-12-05',quantityRemaining:3,unitCost:16,sellingPrice:21,productPrice:20}]},productsLocal:[product]});
const tree=app.buildMgrInventory(),t=text(tree);
for(const word of ['Batch 1','Batch 2','₱20.00','₱21.00'])assert(t.includes(word),word);
const edits=nodes(tree).filter(n=>n.type==='button'&&text(n)==='Edit Selling Price');
assert(!t.includes('sold first')&&!t.includes('product price'));
assert.equal(edits.length,2,'One edit button per batch');
edits[1].props.onClick();
assert.deepEqual({...app.state.priceEditTarget},{productId:1,batchId:11,field:'batch'});
assert.equal(app.state.priceEditValue,'21');
// A cart line cannot straddle two batch prices.
assert.equal(app.saleLimit(product),2);
assert(app.priceLimitMessage(product).includes('next batch price'));
console.log('Selling price is edited per batch, oldest batch first, and carts stop at the current price run.');
