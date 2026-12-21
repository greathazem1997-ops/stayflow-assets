(function () {
'use strict';
if (window.StayFlowChatLoaded) return;
window.StayFlowChatLoaded = true;

const BUCKET = 'internal-chat';
const MAX_FILE = 20 * 1024 * 1024;
const $ = (root, selector) => root.querySelector(selector);
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time = value => value ? new Date(value).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : '';
const safeAvatarUrl = value => { try { const u=new URL(String(value||''),window.location.origin); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch (_) { return ''; } };
const initials = value => String(value||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase() || '?';

async function boot() {
  const supabase = await window.StayFlowReady;
  if (!supabase) return;
  const {data:{user},error} = await supabase.auth.getUser();
  if (error || !user) return;
  const profileResult = await supabase.from('profiles').select('id,company_id,full_name').eq('id',user.id).maybeSingle();
  if (profileResult.error || !profileResult.data || !profileResult.data.company_id) return;
  const profile = profileResult.data;
  const root = document.createElement('div');
  root.id = 'sf-chat-widget-root';
  root.innerHTML = `
    <button class="sf-chat-fab" type="button" aria-label="Open internal chat" aria-expanded="false"><span class="sf-chat-fab-icon">✉</span><span class="sf-chat-fab-count" hidden>0</span></button>
    <section class="sf-chat-popover" aria-label="Internal chat" aria-hidden="true">
      <header class="sf-chat-pop-head"><div><strong>Messages</strong><small>Internal company chat</small></div><button type="button" class="sf-chat-close" aria-label="Close">×</button></header>
      <div class="sf-chat-pop-body">
        <aside class="sf-chat-list-pane"><div class="sf-chat-list-tools"><input class="sf-chat-search" placeholder="Search conversations"><button class="sf-chat-new" type="button" title="New conversation">＋</button></div><div class="sf-chat-conversations"><div class="sf-chat-loading">Loading conversations…</div></div><a class="sf-chat-open-full" href="/chat">Open full chat →</a></aside>
        <main class="sf-chat-thread"><div class="sf-chat-empty"><span>✉</span><b>Your conversations</b><small>Select a conversation or start a new one.</small></div></main>
      </div>
    </section>`;
  document.body.appendChild(root);

  const fab=$ (root,'.sf-chat-fab'), panel=$ (root,'.sf-chat-popover'), list=$ (root,'.sf-chat-conversations'), thread=$ (root,'.sf-chat-thread');
  let conversations=[], selected=null, people=[], channel=null, unread=0;
  const ownPerson={user_id:user.id,full_name:profileResult.data.full_name||user.user_metadata?.full_name||user.email||'You',avatar_url:user.user_metadata?.avatar_url||'',avatar_path:user.user_metadata?.avatar_path||''};
  function personFor(id){return id===user.id?ownPerson:(people.find(p=>p.user_id===id)||{user_id:id,full_name:'Colleague',avatar_url:''});}
  function avatarMarkup(person,sizeClass=''){
    const name=person?.full_name||'Colleague';
    const storedUrl=person?.avatar_path?supabase.storage.from('user-avatars').getPublicUrl(person.avatar_path).data.publicUrl:'';
    const url=safeAvatarUrl(person?.avatar_url||storedUrl);
    return '<span class="sf-chat-avatar '+sizeClass+'"><img alt="" loading="lazy" '+(url?'src="'+esc(url)+'"':'')+' '+(url?'':'hidden')+'><span class="sf-chat-avatar-fallback" '+(url?'hidden':'')+'>'+esc(initials(name))+'</span></span>';
  }
  function activateAvatarFallbacks(scope){scope.querySelectorAll('.sf-chat-avatar img').forEach(img=>{img.addEventListener('error',()=>{img.hidden=true;const fallback=img.parentElement.querySelector('.sf-chat-avatar-fallback');if(fallback)fallback.hidden=false;},{once:true});});}
  function conversationPeer(c){const other=(c?.chat_participants||[]).find(p=>p.user_id!==user.id);return other?personFor(other.user_id):ownPerson;}
  const fullPageConversationId=new URLSearchParams(window.location.search).get('conversation');
  let fullPageAutoOpened=false;
  const fullChatUrl=id=>'/chat'+(id?'?conversation='+encodeURIComponent(id):'');
  const open=()=>{panel.classList.add('is-open');panel.setAttribute('aria-hidden','false');fab.setAttribute('aria-expanded','true');loadConversations();};
  const close=()=>{panel.classList.remove('is-open');panel.setAttribute('aria-hidden','true');fab.setAttribute('aria-expanded','false');};
  fab.addEventListener('click',()=>panel.classList.contains('is-open')?close():open());
  $(root,'.sf-chat-close').addEventListener('click',close);

  async function loadPeople(q='') {
    const {data,error}=await supabase.rpc('sf_internal_chat_search_colleagues_with_avatars',{p_query:q,p_limit:50});
    if(error) throw error;
    people=data||[];
    return people;
  }
  function titleFor(c) {
    if(c.title) return c.title;
    const others=(c.chat_participants||[]).filter(p=>p.user_id!==user.id);
    const names=others.map(p=>people.find(x=>x.user_id===p.user_id)?.full_name).filter(Boolean);
    return names.join(', ') || 'Direct message';
  }
  let unreadRefreshBusy=false;
  let originalDocumentTitle=document.title;
  let chatFaviconLink=null;
  function setChatTabIndicator(count){
    if(window.location.pathname.replace(/\/+$/,'')!=='/chat') return;
    document.title=count>0?'('+count+') Internal Chat':'Internal Chat';
    if(!chatFaviconLink){
      chatFaviconLink=document.querySelector('link[rel~="icon"]');
      if(!chatFaviconLink){chatFaviconLink=document.createElement('link');chatFaviconLink.rel='icon';document.head.appendChild(chatFaviconLink);}
      chatFaviconLink.dataset.sfChatOriginal=chatFaviconLink.href||'';
    }
    const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#59663A';ctx.beginPath();ctx.arc(32,32,29,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#F7F4EC';ctx.font='bold 35px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('H',32,34);
    if(count>0){ctx.fillStyle='#D94B45';ctx.beginPath();ctx.arc(51,13,11,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();}
    chatFaviconLink.href=canvas.toDataURL('image/png');
    const heading=document.querySelector('[data-sf-chat-page] h1');
    if(heading){
      let badge=heading.querySelector('.sf-chat-page-unread-badge');
      if(!badge){badge=document.createElement('span');badge.className='sf-chat-page-unread-badge';badge.setAttribute('aria-live','polite');heading.appendChild(badge);}
      badge.textContent=count>99?'99+':String(count);badge.hidden=count===0;
    }
    Array.from(document.querySelectorAll('.sf-shared-nav-link[href]')).filter(link=>{
      const rawHref=(link.getAttribute('href')||'').trim();
      if(!rawHref || rawHref==='#' || rawHref.startsWith('javascript:')) return false;
      try{return new URL(rawHref,window.location.origin).pathname.replace(/\/+$/,'')==='/chat';}
      catch(_){return false;}
    }).forEach(link=>{
      let badge=link.querySelector('.sf-chat-nav-unread-badge');
      if(!badge){badge=document.createElement('span');badge.className='sf-chat-nav-unread-badge';link.appendChild(badge);}
      badge.textContent=count>99?'99+':String(count);badge.hidden=count===0;
    });
  }
  async function refreshUnreadCount(){
    if(unreadRefreshBusy)return;
    unreadRefreshBusy=true;
    try{
      const membership=await supabase.from('chat_participants').select('conversation_id').eq('user_id',user.id).limit(200);
      if(membership.error)throw membership.error;
      const ids=[...new Set((membership.data||[]).map(x=>x.conversation_id).filter(Boolean))];
      if(!ids.length){unread=0;updateUnreadUI();return;}
      const messages=await supabase.from('chat_messages').select('id,conversation_id').in('conversation_id',ids).neq('sender_user_id',user.id).order('created_at',{ascending:false}).limit(2000);
      if(messages.error)throw messages.error;
      const messageIds=(messages.data||[]).map(m=>m.id);
      if(!messageIds.length){unread=0;updateUnreadUI();return;}
      const reads=await supabase.from('chat_message_reads').select('message_id').eq('user_id',user.id).in('message_id',messageIds);
      if(reads.error)throw reads.error;
      const readIds=new Set((reads.data||[]).map(r=>r.message_id));
      unread=messageIds.reduce((n,id)=>n+(readIds.has(id)?0:1),0);
      updateUnreadUI();
    }catch(e){console.warn('Chat unread count:',e.message||e);}
    finally{unreadRefreshBusy=false;}
  }
  function updateUnreadUI(){
    const badge=$(root,'.sf-chat-fab-count');
    if(badge){badge.hidden=unread===0;badge.textContent=unread>99?'99+':String(unread);}
    fab.classList.toggle('has-unread',unread>0&&!panel.classList.contains('is-open'));
    setChatTabIndicator(unread);
  }

  async function loadConversations() {
    list.innerHTML='<div class="sf-chat-loading">Loading conversations…</div>';
    try {
      await loadPeople();
      /* Fetch membership first, then conversations separately.
         chat_participants has both a direct conversation FK and a composite
         company-consistency FK to chat_conversations, so PostgREST embedding
         without an explicit FK name is ambiguous. */
      const membershipResult=await supabase.from('chat_participants').select('conversation_id,user_id').eq('user_id',user.id).limit(200);
      if(membershipResult.error) throw membershipResult.error;
      const ids=[...new Set((membershipResult.data||[]).map(p=>p.conversation_id).filter(Boolean))];
      if(!ids.length){conversations=[];renderConversations();return;}
      const conversationResult=await supabase.from('chat_conversations').select('id,conversation_type,title,last_message_at').in('id',ids).order('last_message_at',{ascending:false,nullsFirst:false}).limit(60);
      if(conversationResult.error) throw conversationResult.error;
      const visibleIds=(conversationResult.data||[]).map(x=>x.id);
      const participantResult=await supabase.from('chat_participants').select('conversation_id,user_id').in('conversation_id',visibleIds);
      if(participantResult.error) throw participantResult.error;
      const participants=participantResult.data||[];
      const messageResult=await supabase.from('chat_messages')
        .select('id,conversation_id')
        .in('conversation_id',visibleIds)
        .neq('sender_user_id',user.id)
        .order('created_at',{ascending:false})
        .limit(2000);
      if(messageResult.error) throw messageResult.error;
      const incomingMessages=messageResult.data||[];
      const incomingIds=incomingMessages.map(m=>m.id);
      let readIds=new Set();
      if(incomingIds.length){
        const readResult=await supabase.from('chat_message_reads')
          .select('message_id')
          .eq('user_id',user.id)
          .in('message_id',incomingIds);
        if(readResult.error) throw readResult.error;
        readIds=new Set((readResult.data||[]).map(r=>r.message_id));
      }
      const unreadByConversation={};
      incomingMessages.forEach(m=>{
        if(!readIds.has(m.id)) unreadByConversation[m.conversation_id]=(unreadByConversation[m.conversation_id]||0)+1;
      });
      conversations=(conversationResult.data||[]).map(c=>({
        ...c,
        chat_participants:participants.filter(p=>p.conversation_id===c.id),
        unread_count:unreadByConversation[c.id]||0
      }));
      unread=Object.values(unreadByConversation).reduce((sum,count)=>sum+count,0);
      updateUnreadUI();
      renderConversations();
      if(root.classList.contains('sf-chat-full-page') && fullPageConversationId && !fullPageAutoOpened && conversations.some(c=>c.id===fullPageConversationId)){
        fullPageAutoOpened=true;
        await openConversation(fullPageConversationId);
      }
    } catch(e) {list.innerHTML='<div class="sf-chat-error">'+esc(e.message||'Unable to load conversations')+'</div>';}
  }
  function renderConversations(filter='') {
    const fullLink=$(root,'.sf-chat-open-full');
    if(fullLink) fullLink.href=fullChatUrl(selected);
    const rows=conversations.filter(c=>titleFor(c).toLowerCase().includes(filter.toLowerCase()));
    list.innerHTML=rows.length?rows.map(c=>'<button class="sf-chat-conversation '+(selected===c.id?'active':'')+'" data-id="'+c.id+'">'+avatarMarkup(conversationPeer(c))+'<span class="sf-chat-conv-copy"><b>'+esc(titleFor(c))+'</b><small>'+(c.conversation_type==='group'?'Group':'Direct message')+'</small></span>'+(c.unread_count?'<span class="sf-chat-conv-unread" aria-label="'+c.unread_count+' unread messages">'+(c.unread_count>99?'99+':c.unread_count)+'</span>':'')+'<time>'+time(c.last_message_at)+'</time></button>').join(''):'<div class="sf-chat-empty-list">No conversations yet.</div>';
    activateAvatarFallbacks(list);
    list.querySelectorAll('[data-id]').forEach(b=>b.addEventListener('click',()=>openConversation(b.dataset.id)));
  }
  async function openConversation(id) {
    selected=id;renderConversations($(root,'.sf-chat-search').value);
    const c=conversations.find(x=>x.id===id);
    thread.innerHTML='<div class="sf-chat-thread-head"><button type="button" class="sf-chat-mobile-back" aria-label="Back to conversations">←</button>'+avatarMarkup(conversationPeer(c),'sf-chat-avatar-large')+'<div class="sf-chat-thread-title"><b>'+esc(titleFor(c))+'</b><small>Internal conversation</small></div><a href="'+fullChatUrl(id)+'">Full view ↗</a></div><div class="sf-chat-messages"><div class="sf-chat-loading">Loading messages…</div></div><form class="sf-chat-compose"><textarea rows="1" maxlength="10000" placeholder="Write a message…"></textarea><button type="submit">Send</button></form>';
    if(root.classList.contains('sf-chat-full-page')) root.classList.add('sf-chat-show-thread');
    activateAvatarFallbacks(thread);
    const mobileBack=$(thread,'.sf-chat-mobile-back');
    if(mobileBack) mobileBack.addEventListener('click',()=>root.classList.remove('sf-chat-show-thread'));
    const box=$ (thread,'.sf-chat-messages');
    const {data,error}=await supabase.from('chat_messages').select('id,conversation_id,sender_user_id,body,created_at,deleted_at').eq('conversation_id',id).order('created_at',{ascending:true}).limit(100);
    if(error){box.innerHTML='<div class="sf-chat-error">'+esc(error.message)+'</div>';return;}
    renderMessages(box,data||[]);
    const form=$(thread,'form');
    form.addEventListener('submit',async e=>{
      e.preventDefault();const input=$ (form,'textarea');const body=input.value.trim();if(!body)return;
      const btn=$ (form,'button');btn.disabled=true;
      const {data:msg,error:sendError}=await supabase.from('chat_messages').insert({conversation_id:id,sender_user_id:user.id,message_type:'text',body}).select('id,conversation_id,sender_user_id,body,created_at').single();
      btn.disabled=false;
      if(sendError){alert(sendError.message);return;}
      input.value='';renderMessages(box,[...(box._rows||[]),msg]);
      await loadConversations();
    });
    if(channel) await supabase.removeChannel(channel);
    channel=supabase.channel('sf-chat-'+id).on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages',filter:'conversation_id=eq.'+id},async payload=>{
      if(payload.new.sender_user_id!==user.id){
        renderMessages(box,[...(box._rows||[]),payload.new]);
        const {error:readError}=await supabase.rpc('sf_internal_chat_mark_message_read',{p_message_id:payload.new.id});
        if(readError) console.error('Chat mark incoming message read:',readError);
        await refreshUnreadCount();
        await loadConversations();
      }else{
        loadConversations();
      }
    }).subscribe();
    const unreadMessages=(data||[]).filter(m=>m.sender_user_id!==user.id);
    const readResults=await Promise.all(unreadMessages.map(m=>
      supabase.rpc('sf_internal_chat_mark_message_read',{p_message_id:m.id})
    ));
    const readErrors=readResults.filter(result=>result.error);
    if(readErrors.length) console.error('Chat mark messages read:',readErrors.map(result=>result.error));
    await refreshUnreadCount();
    await loadConversations();
  }
  function renderMessages(box,rows) {
    const unique=[];const seen=new Set();rows.forEach(m=>{if(m&&!seen.has(m.id)){seen.add(m.id);unique.push(m);}});
    box._rows=unique;
    box.innerHTML=unique.map(m=>{const person=personFor(m.sender_user_id);return '<div class="sf-chat-message-row '+(m.sender_user_id===user.id?'mine':'theirs')+'">'+avatarMarkup(person,'sf-chat-message-avatar')+'<div class="sf-chat-message '+(m.sender_user_id===user.id?'mine':'theirs')+'"><div>'+esc(m.deleted_at?'Message unavailable':m.body)+'</div><time>'+time(m.created_at)+'</time></div></div>';}).join('')||'<div class="sf-chat-empty-list">Start the conversation.</div>';
    activateAvatarFallbacks(box);
    box.scrollTop=box.scrollHeight;
  }
  async function newConversation() {
    try {
      const all=await loadPeople();
      thread.innerHTML='<div class="sf-chat-thread-head"><div><b>New conversation</b><small>Only active colleagues in your company</small></div></div><div class="sf-chat-new-form"><input class="sf-chat-people-search" placeholder="Find a colleague"><div class="sf-chat-people-list"></div><input class="sf-chat-group-title" maxlength="120" placeholder="Group name (optional)"><button type="button" class="sf-chat-start" disabled>Start conversation</button></div>';
      const pane=$(thread,'.sf-chat-people-list'), search=$(thread,'.sf-chat-people-search'), start=$(thread,'.sf-chat-start'), title=$(thread,'.sf-chat-group-title');
      const chosen=new Map();
      function renderPeople(rows){pane.innerHTML=rows.map(p=>'<label><input type="checkbox" value="'+p.user_id+'"><span><b>'+esc(p.full_name||'Colleague')+'</b><small>'+esc([p.job_title,p.department].filter(Boolean).join(' · '))+'</small></span></label>').join('')||'<small>No colleagues found.</small>';pane.querySelectorAll('input').forEach(i=>i.addEventListener('change',()=>{if(i.checked)chosen.set(i.value,1);else chosen.delete(i.value);start.disabled=!chosen.size;}));}
      renderPeople(all);
      search.addEventListener('input',async()=>{try{renderPeople(await loadPeople(search.value));}catch(e){pane.textContent=e.message;}});
      start.addEventListener('click',async()=>{start.disabled=true;start.textContent='Creating…';const {data,error}=await supabase.rpc('sf_internal_chat_create_conversation',{p_participant_ids:Array.from(chosen.keys()),p_title:title.value.trim()||null});if(error){alert(error.message);start.disabled=false;start.textContent='Start conversation';return;}await loadConversations();await openConversation(data);});
    } catch(e){thread.innerHTML='<div class="sf-chat-error">'+esc(e.message)+'</div>';}
  }
  $(root,'.sf-chat-new').addEventListener('click',newConversation);
  $(root,'.sf-chat-search').addEventListener('input',e=>renderConversations(e.target.value));
  if(window.location.pathname.replace(/\/+$/,'')==='/chat'){
    root.classList.add('sf-chat-full-page');
    const host=document.querySelector('[data-sf-chat-page] .sf-chat-page-main')||document.querySelector('[data-sf-chat-page]');
    if(host){
      const welcome=host.querySelector('.sf-chat-page-welcome');
      if(welcome) welcome.remove();
      host.appendChild(root);
      fab.hidden=true;
      panel.classList.add('is-open');
      panel.setAttribute('aria-hidden','false');
      loadConversations();
    }
  }
  let toastTimer=null;
  function showIncomingMessageToast(message){
    let toast=$(root,'.sf-chat-incoming-toast');
    if(!toast){toast=document.createElement('button');toast.type='button';toast.className='sf-chat-incoming-toast';toast.setAttribute('aria-live','polite');root.appendChild(toast);}
    const sender=personFor(message.sender_user_id);
    toast.innerHTML='<b>'+esc(sender.full_name||'New message')+'</b><span>'+esc(String(message.body||'').slice(0,110))+'</span><small>Open conversation →</small>';
    toast.onclick=()=>{window.location.href=fullChatUrl(message.conversation_id);};
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('is-visible'),6500);
  }
  const globalChannel=supabase.channel('sf-chat-global-'+user.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_messages'},payload=>{
    if(payload.new.sender_user_id!==user.id){
      if(selected===payload.new.conversation_id && panel.classList.contains('is-open')){
        supabase.rpc('sf_internal_chat_mark_message_read',{p_message_id:payload.new.id}).then(()=>refreshUnreadCount(),()=>refreshUnreadCount());
      }else{
        unread++;updateUnreadUI();showIncomingMessageToast(payload.new);
        refreshUnreadCount();
      }
    }
  }).subscribe();
  refreshUnreadCount();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshUnreadCount();});
  window.addEventListener('focus',refreshUnreadCount);
  window.addEventListener('beforeunload',()=>{if(channel)supabase.removeChannel(channel);supabase.removeChannel(globalChannel);});
}
if(window.StayFlowReady){boot().catch(e=>console.error('Hostavation Chat:',e));}
else window.addEventListener('load',()=>boot().catch(e=>console.error('Hostavation Chat:',e)),{once:true});
})();