<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Payment status | KITA</title><link rel="stylesheet" href="{{ asset('styles.css') }}?v={{ filemtime(public_path('styles.css')) }}"></head>
<body class="auth-page payment-page"><main class="auth-card"><div class="auth-card__bar"></div><div class="auth-card__body">
<a id="back-kita" class="payment-back" href="{{ url('/') }}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>Back</a>
<img class="kita-logo" src="{{ asset('images/kita-logo.jpg') }}" alt="KITA - Money. Managed. Smarter." width="150" height="150"><h1 class="auth-title">Payment status</h1><div id="payment-box" class="payment-box" data-status-tone="pending">
<button id="refresh-payment" class="payment-refresh" type="button" aria-label="Refresh status" title="Refresh status"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/></svg></button>
<p id="payment-status" role="status">Checking transaction status...</p>
</div>
<a id="resume-payment" class="primary-button" hidden>Resume payment</a>
<a id="back-checkout" class="primary-button" href="{{ url('/') }}" hidden>Back to Checkout</a>
<button id="cancel-payment" type="button" hidden>Cancel payment</button>
</div></main>
<script>
const uuid={{ Illuminate\Support\Js::from(request('uuid', '')) }};
const csrf={{ Illuminate\Support\Js::from(csrf_token()) }};
const message=document.getElementById('payment-status'),cancel=document.getElementById('cancel-payment');
const resume=document.getElementById('resume-payment');
const box=document.getElementById('payment-box'),refresh=document.getElementById('refresh-payment');
function finished(done){refresh.hidden=done;document.getElementById('back-checkout').hidden=!done;document.getElementById('back-kita').hidden=done;}
let refreshTimer, attempts=0;
async function verify(){
  const r=await fetch('/api/payments/paymongo/'+encodeURIComponent(uuid)+'/verify',{method:'POST',headers:{Accept:'application/json','X-CSRF-TOKEN':csrf}});
  if(!r.ok){const data=await r.json().catch(()=>({}));throw new Error(data.message||'Payment could not be verified.');}
}
async function check(){
  clearTimeout(refreshTimer);
  try {
    // Ask PayMongo now and then; the webhook normally arrives first.
    let warning='';
    if(attempts%5===0)await verify().catch(e=>{warning=' '+e.message;});
    const r=await fetch('/api/transactions/'+encodeURIComponent(uuid),{headers:{Accept:'application/json'}});
    const data=await r.json();if(!r.ok)throw new Error(data.message||'Sign in to view this transaction.');
    box.dataset.statusTone=data.status==='Pending Payment'?'pending':['Paid','Unused'].includes(data.status)?'success':['Cancelled','Failed','Expired','Voided'].includes(data.status)?'danger':'info';
    const pending=data.status==='Pending Payment';
    message.replaceChildren(Object.assign(document.createElement('strong'),{textContent:data.status==='Unused'?'Paid':data.status}),Object.assign(document.createElement('span'),{textContent:data.transactionNumber||data.uuid}));
    cancel.hidden=data.status!=='Pending Payment';
    resume.hidden=true;
    if(data.status==='Pending Payment' && data.checkoutUrl){
      const target=new URL(data.checkoutUrl);
      if(target.protocol==='https:'){resume.href=target.href;resume.hidden=false;}
    }
    if(data.status==='Pending Payment'){
      message.append(Object.assign(document.createElement('small'),{textContent:'Stock stays reserved. Checking automatically.'+warning}));
      if(++attempts<40)refreshTimer=setTimeout(check,3000);
    }
    finished(!pending);
  }catch(e){box.dataset.statusTone='danger';message.textContent=e.message;}
}
cancel.onclick=async()=>{
  if(!window.confirm('Cancel this payment and release the reserved stock?'))return;
  clearTimeout(refreshTimer);
  cancel.disabled=true;
  try{
    const r=await fetch('/api/payments/paymongo/'+encodeURIComponent(uuid)+'/cancel',{method:'POST',headers:{Accept:'application/json','X-CSRF-TOKEN':csrf}});
    const data=await r.json();if(!r.ok)throw new Error(data.message||'Cancellation failed.');
    box.dataset.statusTone=data.message.includes('already paid')?'success':'info';message.textContent=data.message;cancel.hidden=true;resume.hidden=true;finished(true);
  }catch(e){box.dataset.statusTone='danger';message.textContent=e.message;}finally{cancel.disabled=false;}
};
refresh.onclick=()=>{attempts=0;check();};
check();
</script></body></html>
