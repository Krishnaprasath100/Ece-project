// Page-memory credentials are separate from saved conversations and projects.
const chatConnection = (() => {
  let credential = null;
  const geminiDefaults = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
  const hosts = { openai: 'api.openai.com', gemini: 'generativelanguage.googleapis.com' };
  function info() {
    if (!credential) return null;
    const { provider, model } = credential;
    return { configured: true, provider, model, host: hosts[provider] };
  }
  function edit(onChange) {
    const dialog = document.createElement('dialog');
    dialog.className = 'connect-dialog';
    dialog.setAttribute('aria-labelledby', 'connectionTitle');
    dialog.innerHTML = `<form autocomplete="off">
    <div class="plan-actions"><h2 id="connectionTitle">Connect AI</h2><button class="icon-button" type="button" data-close aria-label="Close">×</button></div>
    <p>Chat about any topic. Auto matches the language and script of your messages, including தமிழ் and Tanglish.</p>
    <label>Provider<select name="provider"><option value="openai">OpenAI</option><option value="gemini">Google Gemini</option></select></label>
    <small data-gemini>Use a free-tier project in <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>. Quotas apply. A paid project may incur charges.</small>
    <label>API key<input type="password" name="secret" required minlength="8" maxlength="512" autocomplete="off" placeholder="Enter your provider key"></label>
    <button type="button" class="button-secondary" data-load>Load my models</button>
    <label>Chat model<select name="model" required></select></label>
    <label hidden data-custom>Custom model ID<input name="custom" maxlength="100" spellcheck="false"></label>
    <small data-model-id></small>
    <p role="status" data-status></p>
    <p>Your key stays in page memory until disconnect or refresh. Loading the list sends only your credentials through this server to your provider. Chat requests include up to 12 messages. Provider charges may apply.</p>
    <div class="plan-actions"><button type="button" class="button-secondary" data-disconnect>Disconnect</button><button class="button-primary">Use AI chat</button></div>
    </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form'),
      { provider, model, secret, custom } = form.elements;
    const load = form.querySelector('[data-load]');
    const status = form.querySelector('[data-status]');
    let pending, listed = false;
    const submit = form.querySelector('[type="submit"], .button-primary');
    const currentKey = () => secret.value.trim() ||
      (credential?.provider === provider.value ? credential.key : '');
    function keyPrompt() {
      form.querySelector('[data-gemini]').hidden = provider.value !== 'gemini';
      const reuse = credential?.provider === provider.value;
      secret.required = !reuse;
      secret.placeholder = reuse ? 'Using current key. Type to replace it.' : 'Enter your provider key';
    }
    function selectedId() {
      return model.value === 'custom' ? custom.value.trim() : model.value;
    }
    function updateModel() {
      submit.disabled = !model.value || Boolean(pending);
      custom.required = model.value === 'custom';
      form.querySelector('[data-custom]').hidden = !custom.required;
      form.querySelector('[data-model-id]').textContent = custom.required ? '' : model.value;
    }
    function populate(selected, ids) {
      listed = Boolean(ids?.length);
      model.replaceChildren(new Option('Select a chat model', ''));
      model.options[0].disabled = true;
      if (!listed && provider.value === 'gemini') {
        model.add(new Option('Gemini 3.5 Flash-Lite', geminiDefaults[0]));
      }
      for (const id of ids || []) model.add(new Option(id, id));
      model.add(new Option('Enter a custom ID...', 'custom'));
      model.value = '';
      custom.value = '';
      if (listed) {
        const preferred = provider.value === 'gemini'
          ? /^gemini-[\d.]+-flash$/i
          : /^gpt-[\d.]+-mini$/i;
        const lite = provider.value === 'gemini' && geminiDefaults.find(id => ids.includes(id));
        model.value = ids.includes(selected) ? selected : (lite || ids.find(id => preferred.test(id)) || ids[0]);
      } else if (provider.value === 'gemini' && (!selected || selected === geminiDefaults[0])) {
        model.value = geminiDefaults[0];
      } else if (selected) {
        model.value = 'custom';
        custom.value = selected;
      }
      updateModel();
      status.textContent = listed
        ? 'Model selected. You can change it before starting chat. Access and quotas may vary.'
        : 'Enter your key to start, or load your models to check availability.';
    }
    function resetList(selected) {
      pending?.abort();
      pending=null;
      load.disabled=false;
      secret.setCustomValidity('');
      populate(selected);
    }
    provider.value = credential?.provider || 'gemini';
    keyPrompt();
    populate(credential?.model);
    model.onchange = updateModel;
    provider.onchange = () => {
      secret.value = '';
      keyPrompt();
      resetList();
    };
    secret.oninput = () => {
      secret.setCustomValidity('');
      if (listed || pending) resetList();
    };
    load.onclick=async()=>{
      if(!window.isSecureContext){status.textContent='Use localhost or HTTPS.';return}
      if(!/^[!-~]{8,512}$/.test(currentKey())){
        secret.setCustomValidity('Enter a valid API key to load your models.');
        secret.reportValidity();return;
      }
      const request=pending=new AbortController();
      load.disabled=true;
      submit.disabled = true;
      status.textContent='Checking provider model list…';
      try{
        const result=await api('/chat/models/'+provider.value,{
          signal:request.signal,cache:'no-store',redirect:'error',
          headers:{Authorization:'Bearer '+currentKey()}
        });
        if(pending!==request)return;
        if(result.models.length)populate(selectedId(), result.models);
        else {
          populate();
          model.value = '';
          status.textContent='No chat models returned. Check your key permissions or enter a custom ID.';
        }
      }catch(err){
        if(pending===request)status.textContent=err.message;
      }finally{
        if(pending===request){pending=null;load.disabled=false;updateModel()}
      }
    };
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    const disconnect = dialog.querySelector('[data-disconnect]');
    disconnect.hidden = !credential;
    disconnect.onclick = () => {
      credential = null;
      dialog.close();
      onChange(null);
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (pending) return;
      if (!window.isSecureContext) {
        toast('Use localhost or HTTPS to enter a key.');
        return;
      }
      if (!/^[!-~]{8,512}$/.test(currentKey())) {
        secret.setCustomValidity('Check your API key for spaces or missing characters.');
        secret.reportValidity();
        return;
      }
      if (!/^[a-zA-Z0-9._:-]+$/.test(selectedId())) {
        status.textContent='Enter a valid model ID';
        return;
      }
      credential = {
        provider: provider.value,
        model: selectedId(),
        key: currentKey(),
      };
      dialog.close();
      onChange(info());
    };
    dialog.onclose = () => {
      pending?.abort();
      secret.value = '';
      dialog.remove();
    };
    dialog.showModal();
  }
  async function send(messages, language, signal) {
    const headers = { 'Content-Type': 'application/json' };
    const body = { messages, language };
    if (credential) {
      body.provider = credential.provider;
      body.model = credential.model;
      headers.Authorization = 'Bearer ' + credential.key;
    }
    return api('/chat', { method: 'POST', headers, signal, body: JSON.stringify(body) });
  }
  return { edit, info, send };
})();
