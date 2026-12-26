(function(w){
  'use strict';
  if(w.HostavationXPay)return;
  async function start(flow, targetId){
    if(!['saas','homes'].includes(flow))throw new Error('Unsupported checkout type.');
    if(!targetId)throw new Error('Missing payment or booking reference.');
    if(!w.StayFlowSupabase||!w.StayFlowSupabase.functions)throw new Error('Payment service is not ready. Refresh and try again.');
    var payload={flow:flow,idempotency_key:w.crypto.randomUUID()};
    if(flow==='saas')payload.payment_id=targetId;else payload.booking_id=targetId;
    var result=await w.StayFlowSupabase.functions.invoke('xpay-create-checkout',{body:payload});
    if(result.error)throw new Error(result.error.message||'Could not start online payment.');
    var data=result.data||{};
    if(!data.checkout_url||!/^https:\/\/checkout\.xpay\.app\//.test(data.checkout_url)){
      throw new Error(data.error||'XPay did not return a valid hosted checkout URL.');
    }
    w.location.assign(data.checkout_url);
    return data;
  }
  w.HostavationXPay={
    startSaas:function(paymentId){return start('saas',paymentId);},
    startHomes:function(bookingId){return start('homes',bookingId);}
  };
})(window);
