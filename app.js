(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const APP_VERSION = '5.0';
  const STORE = 'manuai.v5';
  const PREVIOUS_STORES = ['manuai.v4', 'manuai.v3', 'manuai.v2', 'manuai.v1'];
  // URL de production du Chat Trigger n8n — conservée depuis la version précédente.
  const WEBHOOK_URL = 'https://manuai.app.n8n.cloud/webhook/5e0a1ccc-aebe-4bce-8c83-c414c3281d1a/chat';
  const defaults = { chats: [], activeId: null, theme: 'dark', accent: 'violet', saveHistory: true, enterToSend: true, autoScroll: true, density: 'comfortable', fontSize: 'normal', sortNewest: true, reduceMotion: false };
  let state = loadState();
  let sending = false;
  let toastTimer;
  let activeController = null;

  function loadState() {
    try {
      let raw = localStorage.getItem(STORE);
      if (!raw) for (const key of PREVIOUS_STORES) { raw = localStorage.getItem(key); if (raw) break; }
      const saved = raw ? JSON.parse(raw) : {};
      return { ...defaults, ...saved, chats: Array.isArray(saved.chats) ? saved.chats.map(chat=>({...chat,pinned:!!chat.pinned,messages:Array.isArray(chat.messages)?chat.messages:[]})) : [] };
    } catch { return { ...defaults }; }
  }
  function persist() {
    try {
      if (state.saveHistory) localStorage.setItem(STORE, JSON.stringify(state));
      else { localStorage.removeItem(STORE); PREVIOUS_STORES.forEach(key => localStorage.removeItem(key)); }
    } catch { toast('Stockage local indisponible ou saturé.'); }
  }
  function makeId() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  function activeChat() { return state.chats.find(chat => chat.id === state.activeId); }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]); }
  function safeUrl(value) { try { const url = new URL(value); return ['http:','https:'].includes(url.protocol) ? url.href : null; } catch { return null; } }

  // Markdown sûr : tout texte est échappé avant de devenir du HTML.
  function inlineMarkdown(source) {
    // Certains modèles échappent les marqueurs Markdown : on normalise ces variantes.
    let text = escapeHtml(String(source ?? '').replace(/\\([*_~`])/g, '$1'));
    const stash = [];
    const hold = html => { const key = `\u0000M${stash.length}\u0000`; stash.push(html); return key; };
    text = text.replace(/`([^`\n]+)`/g, (_, code) => hold(`<code class="inline-code">${code}</code>`));
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (all, label, url) => { const href = safeUrl(url.replace(/&amp;/g,'&')); return href ? hold(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`) : all; });
    // Gras : prend aussi en charge les underscores et les marqueurs parfois espacés.
    text = text.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__([\s\S]+?)__/g, '<strong>$1</strong>')
      .replace(/~~([\s\S]+?)~~/g, '<del>$1</del>')
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');
    return text.replace(/\u0000M(\d+)\u0000/g, (_, index) => stash[Number(index)] || '');
  }
  function renderMarkdown(source) {
    const blocks = [];
    let text = String(source ?? '').replace(/\r\n?/g,'\n').replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const language = escapeHtml((lang || '').trim() || 'Code');
      const html = `<pre class="code-block"><div class="code-head"><span>${language}</span><button class="copy-code" type="button">Copier</button></div><code>${escapeHtml(code.replace(/\n$/,''))}</code></pre>`;
      const key = `\u0000B${blocks.length}\u0000`; blocks.push(html); return `\n${key}\n`;
    });
    const lines = text.split('\n'), out = [];
    let paragraph = [], listType = null, listItems = [];
    const flushP = () => { if (paragraph.length) { out.push(`<p>${inlineMarkdown(paragraph.join('\n')).replace(/\n/g,'<br>')}</p>`); paragraph = []; } };
    const flushL = () => { if (listType) { const task = listItems.some(item => /^\[([ xX])\]\s/.test(item)); out.push(`<${listType}${task ? ' class="task-list"' : ''}>${listItems.map(item => { const match = item.match(/^\[([ xX])\]\s(.*)$/); return `<li>${match ? `<input type="checkbox" disabled ${match[1].toLowerCase()==='x'?'checked':''}>${inlineMarkdown(match[2])}` : inlineMarkdown(item)}</li>`; }).join('')}</${listType}>`); listType = null; listItems = []; } };
    const isTableRow = line => /^\s*\|.*\|\s*$/.test(line);
    for (let i=0;i<lines.length;i++) {
      const line = lines[i], trimmed = line.trim();
      const block = trimmed.match(/^\u0000B(\d+)\u0000$/);
      if (block) { flushP(); flushL(); out.push(blocks[Number(block[1])] || ''); continue; }
      if (!trimmed) { flushP(); flushL(); continue; }
      if (isTableRow(line) && i+1<lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i+1])) {
        flushP(); flushL(); const parse = row => row.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(cell=>cell.trim());
        const headers = parse(line); i++;
        let rows=[]; while(i+1<lines.length && isTableRow(lines[i+1])) rows.push(parse(lines[++i]));
        out.push(`<table><thead><tr>${headers.map(cell=>`<th>${inlineMarkdown(cell)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${headers.map((_,j)=>`<td>${inlineMarkdown(row[j]||'')}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue;
      }
      const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (heading) { flushP(); flushL(); const level=heading[1].length; out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`); continue; }
      if (/^(---+|___+|\*\*\*+)$/.test(trimmed)) { flushP(); flushL(); out.push('<hr>'); continue; }
      const quote = trimmed.match(/^>\s?(.*)$/);
      if (quote) { flushP(); flushL(); out.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`); continue; }
      const unordered=trimmed.match(/^[-*+]\s+(.+)$/), ordered=trimmed.match(/^\d+[.)]\s+(.+)$/);
      if (unordered || ordered) { flushP(); const type=unordered?'ul':'ol'; if(listType && listType!==type) flushL(); listType=type; listItems.push((unordered||ordered)[1]); continue; }
      flushL(); paragraph.push(line);
    }
    flushP(); flushL();
    return out.join('').replace(/\u0000B(\d+)\u0000/g,(_,index)=>blocks[Number(index)]||'');
  }

  function toast(message) { const el=$('#toast'); el.textContent=message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),2600); }
  function applyPreferences() {
    const actual=state.theme==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):state.theme;
    document.documentElement.dataset.theme=actual; document.documentElement.dataset.accent=state.accent||'violet';
    document.body.classList.toggle('density-compact',state.density==='compact'); document.body.classList.toggle('reduce-motion',!!state.reduceMotion); document.body.classList.remove('font-small','font-large'); if(state.fontSize!=='normal') document.body.classList.add(`font-${state.fontSize}`);
    $$('[data-theme]').forEach(button=>button.classList.toggle('selected',button.dataset.theme===state.theme));
    $$('[data-accent]').forEach(button=>button.classList.toggle('selected',button.dataset.accent===state.accent));
    const meta=$('meta[name="theme-color"]'); if(meta) meta.content=actual==='dark'?'#101116':'#f6f7fb';
  }
  function closeSidebar() { $('#sidebar').classList.remove('open'); $('#mobileScrim').classList.remove('show'); }
  function newChat() { const chat={id:makeId(),title:'Nouvelle conversation',messages:[],updatedAt:Date.now()}; state.chats.unshift(chat);state.activeId=chat.id;persist();render();$('#messageInput').focus();closeSidebar(); }
  function selectChat(id) { state.activeId=id;persist();render();closeSidebar(); }
  function deleteChat(id) { state.chats=state.chats.filter(chat=>chat.id!==id);if(state.activeId===id)state.activeId=state.chats[0]?.id||null;persist();render(); }
  function renderHistory() {
    const query=$('#searchChats').value.trim().toLocaleLowerCase('fr'), nav=$('#chatHistory');nav.innerHTML='';
    const chats=[...state.chats].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||(state.sortNewest?-1:1)*(a.updatedAt-b.updatedAt));
    const matches=chats.filter(chat=>(chat.title||'').toLocaleLowerCase('fr').includes(query)||(chat.messages||[]).some(message=>(message.text||'').toLocaleLowerCase('fr').includes(query)));
    if(!matches.length){const empty=document.createElement('div');empty.className='history-empty';empty.textContent=query?'Aucune conversation trouvée.':'Tes conversations apparaîtront ici.';nav.append(empty);return;}
    matches.forEach(chat=>{const row=document.createElement('div');row.className=`history-item${chat.id===state.activeId?' active':''}${chat.pinned?' pinned':''}`;const select=document.createElement('button');select.type='button';select.className='history-select';select.innerHTML=`<span class="history-icon">${chat.pinned?'◆':'◷'}</span><span class="history-name">${escapeHtml(chat.title||'Conversation')}</span>`;select.addEventListener('click',()=>selectChat(chat.id));const pin=document.createElement('button');pin.type='button';pin.className='history-tool';pin.title=chat.pinned?'Désépingler':'Épingler';pin.setAttribute('aria-label',pin.title);pin.textContent=chat.pinned?'◆':'◇';pin.addEventListener('click',event=>{event.stopPropagation();chat.pinned=!chat.pinned;persist();renderHistory();toast(chat.pinned?'Conversation épinglée.':'Conversation désépinglée.');});const remove=document.createElement('button');remove.type='button';remove.className='delete-chat';remove.title='Supprimer cette conversation';remove.setAttribute('aria-label','Supprimer cette conversation');remove.textContent='×';remove.addEventListener('click',event=>{event.stopPropagation();if(confirm(`Supprimer « ${chat.title||'Conversation'} » ?`))deleteChat(chat.id);});row.append(select,pin,remove);nav.append(row);});
  }
  function renderMessages() {
    const chat=activeChat(),box=$('#messages');box.innerHTML='';$('#welcome').hidden=!!(chat&&(chat.messages||[]).length);$('#currentTitle').textContent=chat?.title||'Nouvelle conversation';
    if(!chat)return;
    (chat.messages||[]).forEach(message=>{const row=document.createElement('article');row.className=`message ${message.role==='user'?'user':'assistant'}`;if(message.role!=='user'){const avatar=document.createElement('div');avatar.className='message-avatar';avatar.textContent='✦';row.append(avatar);}const column=document.createElement('div');column.className='message-column';const content=document.createElement('div');content.className='message-content';content.innerHTML=renderMarkdown(message.text);column.append(content);{const actions=document.createElement('div');actions.className='message-actions';const copy=document.createElement('button');copy.type='button';copy.className='message-action';copy.textContent='Copier';copy.addEventListener('click',()=>copyText(message.text));actions.append(copy);const isLast=chat.messages[chat.messages.length-1]===message;if(message.role!=='user'&&isLast){const again=document.createElement('button');again.type='button';again.className='message-action';again.textContent='↻ Régénérer';again.addEventListener('click',()=>regenerateLast());actions.append(again);}if(message.role==='user'&&chat.messages.slice().reverse().find(item=>item.role==='user')===message){const edit=document.createElement('button');edit.type='button';edit.className='message-action';edit.textContent='Modifier';edit.addEventListener('click',()=>editLastUser());actions.append(edit);}column.append(actions);}row.append(column);box.append(row);});
    if(state.autoScroll) requestAnimationFrame(()=>{$('#conversation').scrollTop=$('#conversation').scrollHeight;});
  }
  function render(){applyPreferences();renderHistory();renderMessages();}
  function addMessage(role,text){const chat=activeChat();if(!chat)return;chat.messages.push({role,text:String(text),time:Date.now()});if(chat.title==='Nouvelle conversation'&&role==='user'){const clean=text.trim().replace(/\s+/g,' ');chat.title=clean.slice(0,42)+(clean.length>42?'…':'');}chat.updatedAt=Date.now();persist();render();}
  function showTyping(){const row=document.createElement('article');row.className='message assistant';row.id='typingIndicator';row.innerHTML='<div class="message-avatar">✦</div><div class="message-column"><div class="message-content"><div class="typing"><i></i><i></i><i></i><span>Manu AI réfléchit…</span></div></div></div>';$('#messages').append(row);if(state.autoScroll)$('#conversation').scrollTop=$('#conversation').scrollHeight;}
  function setBusy(busy){sending=busy;$('#sendButton').disabled=busy;$('#messageInput').disabled=busy;$('#connectionLabel').textContent=busy?'Réflexion…':'Prêt';$('#connectionStatus').classList.remove('offline');$('#sendButton').innerHTML=busy?'<span class="send-spinner"></span>':'↑';$('#stopButton').hidden=!busy;}
  function stopGeneration(){if(activeController){activeController.abort();activeController=null;$('#typingIndicator')?.remove();setBusy(false);$('#connectionLabel').textContent='Arrêté';addMessage('assistant','Génération arrêtée.');$('#messageInput').disabled=false;$('#messageInput').focus();}}
  function extractAnswer(data){const item=Array.isArray(data)?data[0]:data;if(typeof item==='string')return item;return item?.output??item?.text??item?.response??item?.message??item?.answer??item?.data?.output??item?.data?.text??item?.choices?.[0]?.message?.content;}
  async function sendMessage(raw){const text=raw.trim();if(sending||!text)return;if(!activeChat())newChat();const sessionId=activeChat().id;addMessage('user',text);$('#messageInput').value='';resizeInput();setBusy(true);showTyping();
    try{const url=new URL(WEBHOOK_URL);url.searchParams.set('action','sendMessage');const controller=new AbortController();activeController=controller;const timeout=setTimeout(()=>controller.abort(),120000);let response;try{response=await fetch(url.toString(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId,chatInput:text}),signal:controller.signal});}finally{clearTimeout(timeout);}if(!response.ok)throw new Error(`Le serveur n8n a répondu (${response.status}).`);const rawResponse=await response.text();let data;try{data=JSON.parse(rawResponse);}catch{data=rawResponse;}const answer=extractAnswer(data);if(answer===undefined||answer===null||answer==='')throw new Error('La réponse n8n ne contient pas de texte exploitable (output, text ou response).');$('#typingIndicator')?.remove();addMessage('assistant',typeof answer==='string'?answer:JSON.stringify(answer,null,2));}
    catch(error){$('#typingIndicator')?.remove();if(error.name==='AbortError'){if(sending)addMessage('assistant','Le délai de réponse est dépassé. Tu peux réessayer.');}else{const detail=error.message;addMessage('assistant',`Je n'arrive pas à joindre Manu AI pour le moment.\n\n**Détail :** ${detail}\n\nVérifie que le workflow n8n est actif et que l'origine GitHub Pages est autorisée dans les paramètres CORS.`);$('#connectionLabel').textContent='Connexion à vérifier';$('#connectionStatus').classList.add('offline');}}
    finally{activeController=null;setBusy(false);$('#messageInput').disabled=false;$('#messageInput').focus();}
  }
  function regenerateLast(){const chat=activeChat();if(!chat||sending)return;let lastAssistant=chat.messages[chat.messages.length-1];if(lastAssistant?.role==='assistant')chat.messages.pop();const lastUser=chat.messages[chat.messages.length-1];if(!lastUser||lastUser.role!=='user'){persist();render();toast('Aucun message à régénérer.');return;}const prompt=lastUser.text;chat.messages.pop();persist();render();sendMessage(prompt);}
  function resizeInput(){const input=$('#messageInput');input.style.height='auto';input.style.height=`${Math.min(input.scrollHeight,190)}px`;}
  function openSettings(){ $('#saveHistory').checked=state.saveHistory;$('#enterToSend').checked=state.enterToSend;$('#autoScroll').checked=state.autoScroll;$('#densitySelect').value=state.density;$('#fontSizeSelect').value=state.fontSize;$('#reduceMotion').checked=!!state.reduceMotion;$('#settingsBackdrop').hidden=false;document.body.classList.add('modal-open'); }
  function closeSettings(){ $('#settingsBackdrop').hidden=true;document.body.classList.remove('modal-open'); }
  async function copyText(text){try{await navigator.clipboard.writeText(text);toast('Copié dans le presse-papiers.');}catch{toast('La copie est indisponible dans ce navigateur.');}}
  function exportCurrent(){const chat=activeChat();if(!chat||!chat.messages.length){toast('Cette conversation est encore vide.');return;}const content=`# ${chat.title}\n\n`+chat.messages.map(message=>`**${message.role==='user'?'Emanuel':'Manu AI'}**\n\n${message.text}`).join('\n\n---\n\n');downloadFile(`${safeFilename(chat.title)}.md`,content,'text/markdown;charset=utf-8');}
  function exportAll(){const blob=JSON.stringify({format:'manuai-backup',version:5,exportedAt:new Date().toISOString(),chats:state.chats},null,2);downloadFile(`manuai-sauvegarde-${new Date().toISOString().slice(0,10)}.json`,blob,'application/json');}
  function downloadFile(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Export prêt.');}
  function safeFilename(name){return String(name||'conversation').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9-_]+/gi,'-').replace(/^-|-$/g,'').slice(0,50)||'conversation';}
  function renameCurrent(){const chat=activeChat();if(!chat){toast('Crée une conversation avant de la renommer.');return;}const title=prompt('Nouveau titre de conversation :',chat.title);if(title===null)return;const clean=title.trim().slice(0,70);if(!clean){toast('Le titre ne peut pas être vide.');return;}chat.title=clean;chat.updatedAt=Date.now();persist();render();toast('Conversation renommée.');}

  function editLastUser(){const chat=activeChat();if(!chat||sending)return;const index=chat.messages.map(m=>m.role).lastIndexOf('user');if(index<0)return;const old=chat.messages[index].text;const revised=prompt('Modifier ton message :',old);if(revised===null)return;if(!revised.trim()){toast('Le message ne peut pas être vide.');return;}chat.messages=chat.messages.slice(0,index);persist();render();sendMessage(revised);}
  function copyConversation(){const chat=activeChat();if(!chat||!chat.messages.length){toast('Aucun message à copier.');return;}const text=chat.messages.map(m=>`${m.role==='user'?'Emanuel':'Manu AI'}\n${m.text}`).join('\n\n');copyText(text);}
  function clearCurrentChat(){const chat=activeChat();if(!chat||!chat.messages.length){toast('Cette conversation est déjà vide.');return;}if(!confirm('Effacer tous les messages de cette conversation ?'))return;chat.messages=[];chat.title='Nouvelle conversation';chat.updatedAt=Date.now();persist();render();toast('Conversation vidée.');}

  $('#newChat').addEventListener('click',newChat);
  $('#messageForm').addEventListener('submit',event=>{event.preventDefault();sendMessage($('#messageInput').value);});
  $('#stopButton').addEventListener('click',stopGeneration);
  $('#messageInput').addEventListener('input',resizeInput);
  $('#messageInput').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&state.enterToSend){event.preventDefault();$('#messageForm').requestSubmit();}});
  $('#searchChats').addEventListener('input',renderHistory);
  $('#sortChats').addEventListener('click',()=>{state.sortNewest=!state.sortNewest;renderHistory();toast(state.sortNewest?'Plus récents en premier.':'Plus anciens en premier.');});
  $('#openSettings').addEventListener('click',openSettings);$('#openSettingsFromSide').addEventListener('click',openSettings);$('#closeSettings').addEventListener('click',closeSettings);$('#doneSettings').addEventListener('click',closeSettings);
  $('#settingsBackdrop').addEventListener('click',event=>{if(event.target===$('#settingsBackdrop'))closeSettings();});document.addEventListener('keydown',event=>{if(event.key==='Escape')closeSettings();if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();newChat();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='/'){$('#searchChats').focus();event.preventDefault();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='b'){event.preventDefault();$('#menuToggle').click();}});
  $('#menuToggle').addEventListener('click',()=>{$('#sidebar').classList.toggle('open');$('#mobileScrim').classList.toggle('show');});$('#sidebarClose').addEventListener('click',closeSidebar);$('#mobileScrim').addEventListener('click',closeSidebar);
  $$('[data-theme]').forEach(button=>button.addEventListener('click',()=>{state.theme=button.dataset.theme;persist();applyPreferences();}));
  $$('[data-accent]').forEach(button=>button.addEventListener('click',()=>{state.accent=button.dataset.accent;persist();applyPreferences();}));
  $$('.settings-tab').forEach(button=>button.addEventListener('click',()=>{$$('.settings-tab').forEach(tab=>tab.classList.toggle('active',tab===button));$$('.settings-panel').forEach(panel=>panel.classList.toggle('active',panel.dataset.panel===button.dataset.tab));}));
  $('#saveHistory').addEventListener('change',event=>{state.saveHistory=event.target.checked;persist();toast(state.saveHistory?'Historique activé.':'Historique désactivé.');});
  $('#enterToSend').addEventListener('change',event=>{state.enterToSend=event.target.checked;persist();});$('#autoScroll').addEventListener('change',event=>{state.autoScroll=event.target.checked;persist();});
  $('#densitySelect').addEventListener('change',event=>{state.density=event.target.value;persist();applyPreferences();});$('#fontSizeSelect').addEventListener('change',event=>{state.fontSize=event.target.value;persist();applyPreferences();});
  $('#reduceMotion').addEventListener('change',event=>{state.reduceMotion=event.target.checked;persist();applyPreferences();});
  $('#clearHistory').addEventListener('click',()=>{if(!confirm('Supprimer toutes les conversations enregistrées sur cet appareil ? Cette action est définitive.'))return;state.chats=[];state.activeId=null;persist();render();toast('Historique supprimé.');});
  $('#exportChat').addEventListener('click',exportCurrent);$('#renameChat').addEventListener('click',renameCurrent);$('#backupChats').addEventListener('click',exportAll);
  $('#copyConversation')?.addEventListener('click',copyConversation);$('#clearCurrentChat')?.addEventListener('click',clearCurrentChat);
  $('#importFile').addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;try{const backup=JSON.parse(await file.text());if(!Array.isArray(backup.chats))throw new Error('Format de sauvegarde invalide.');const incoming=backup.chats.filter(chat=>chat&&chat.id&&Array.isArray(chat.messages));const ids=new Set(state.chats.map(chat=>chat.id));incoming.forEach(chat=>{if(ids.has(chat.id))chat.id=makeId();ids.add(chat.id);});state.chats=[...incoming,...state.chats];state.activeId=state.chats[0]?.id||null;persist();render();toast(`${incoming.length} conversation(s) importée(s).`);}catch(error){toast(error.message||'Impossible de lire cette sauvegarde.');}finally{event.target.value='';}});
  $('#shareButton')?.addEventListener('click',()=>copyText(location.href));
  document.addEventListener('click',event=>{const button=event.target.closest('.copy-code');if(!button)return;const code=button.closest('.code-block')?.querySelector('code')?.textContent||'';copyText(code);});
  $$('.suggestion').forEach(button=>button.addEventListener('click',()=>sendMessage(button.dataset.prompt||'')));
  if(state.chats.length&&!state.activeId)state.activeId=state.chats[0].id;
  render();
  if(state.theme==='system')matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyPreferences);
})();
