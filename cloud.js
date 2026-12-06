const blankBook = () => ({products:[],suppliers:[],quotes:[]});
let revision=0, busy=false, authenticated=false, dirty=false;
let refreshVersion = 0;
let lastSaved=blankBook();
const panel=document.querySelector('main');
const statusText=message=>{$('syncStatus').textContent=message};
const config=window.priceCloudConfig;
const recoveryFlag = 'parsaArtPasswordRecovery';
const callback = new URLSearchParams(location.hash.slice(1));
const recoveryLink = callback.get('type') === 'recovery';
const callbackFailed = callback.has('error') || callback.has('error_code');
let recovering = sessionStorage.getItem(recoveryFlag) === 'yes' || recoveryLink;
const client=config.url && config.publishableKey && window.supabase
  ? window.supabase.createClient(config.url,config.publishableKey) : null;

function clearDrafts(){
  $('productForm').reset(); $('supplierForm').reset(); $('pid').value='';
  $('productHeading').textContent='ثبت کالا یا استعلام جدید'; dirty=false;
}
async function fetchBook(){
  const {data,error}=await client.from('price_books').select('book,revision').maybeSingle();
  if(error) throw error;
  return {book:data?.book??blankBook(),revision:data?.revision??0};
}
function applySnapshot(snapshot){
  revision=snapshot.revision;
  lastSaved=structuredClone(snapshot.book);
  db=snapshot.book;
  render();
}
async function refresh(force=false){
  if(!authenticated || busy || (!force && document.hidden))return;
  const version = ++refreshVersion;
  // Only an explicit reload locks the form. Background reads can overlap typing or a save.
  if (force) {
    busy = true;
    panel.inert = true;
  }
  try {
    const next = await fetchBook();
    if (!authenticated || version !== refreshVersion) return;
    if (force || next.revision !== revision) {
      if (!force && (dirty || document.activeElement?.matches('main input, main textarea, main select'))) {
        statusText('فهرست در دستگاه دیگری تغییر کرده است. قبل از ثبت، فرم را بررسی کنید.');
        return;
      }
      applySnapshot(next);
    }
    statusText('فهرست به‌روز است');
  } catch {
    if (authenticated && version === refreshVersion) statusText('دریافت اطلاعات ممکن نشد. اتصال را بررسی کنید.');
  } finally {
    if (force) {
      busy = false;
      panel.inert = !authenticated;
    }
  }
}
async function persist(){
  if(!authenticated || busy)return false;
  ++refreshVersion;
  busy=true;panel.inert=true;statusText('در حال ذخیره…');
  try{
    const next=revision+1;
    const table=client.from('price_books');
    const op=revision ? table.update({book:db,revision:next}).eq('revision',revision)
                      : table.insert({book:db,revision:1});
    const {data,error}=await op.select('revision').maybeSingle();
    if(error || !data){
      if(!data && (!error || error.code==='23505')){
        applySnapshot(await fetchBook());
        clearDrafts();
        throw Error('هم‌زمان در دستگاه دیگر تغییری ثبت شد. فهرست تازه نمایش داده شد؛ تغییر خود را دوباره وارد کنید.');
      }
      throw Error('ثبت تأیید نشد. اتصال را بررسی کنید و فهرست را تازه کنید.');
    }
    revision=data.revision;lastSaved=structuredClone(db);dirty=false;render();
    statusText('ذخیره شد');return true;
  }catch(e){db=structuredClone(lastSaved);render();statusText(e.message);return false}
  finally{busy=false;panel.inert=!authenticated}
}
async function start(){
  if(!client){statusText('برای راه‌اندازی، نشانی پروژه و کلید عمومی را در config.js تنظیم کنید.');return}
  $('loginButton').disabled=false;
  const recoveryForm = document.createElement('form');
  recoveryForm.hidden = true;
  recoveryForm.innerHTML = '<label>رمز جدید برنامه<input type="password" name="newPassword" autocomplete="new-password" required minlength="6"></label><button class="primary">ذخیره رمز جدید</button>';
  $('login').after(recoveryForm);
  recoveryForm.onsubmit = async event => {
    event.preventDefault();
    const button = recoveryForm.querySelector('button');
    button.disabled = true;
    try {
      const {error} = await client.auth.updateUser({password: recoveryForm.elements.newPassword.value});
      if (error) throw error;
      recoveryForm.reset();
      recoveryForm.hidden = true;
      recovering = false;
      sessionStorage.removeItem(recoveryFlag);
      const {data} = await client.auth.getSession();
      await showSession(data.session);
      statusText('رمز جدید ذخیره شد.');
    } catch (error) {
      statusText('ثبت رمز انجام نشد. ' + error.message);
    } finally {
      button.disabled = false;
    }
  };
  async function showSession(session){
    if (session && recovering && !callbackFailed) {
      sessionStorage.setItem(recoveryFlag, 'yes');
      authenticated = false;
      panel.hidden = true;
      panel.inert = true;
      $('logout').hidden = true;
      $('login').hidden = true;
      recoveryForm.hidden = false;
      statusText('برای حساب فهرست قیمت‌ها یک رمز جدید تعیین کنید.');
      return;
    }
    if (!session) {
      recoveryForm.hidden = true;
      recovering = false;
      sessionStorage.removeItem(recoveryFlag);
    }
    if(!session){authenticated=false;panel.hidden=true;panel.inert=true;$('login').hidden=false;$('logout').hidden=true;applySnapshot({book:blankBook(),revision:0});clearDrafts();statusText(callbackFailed || recoveryLink ? 'لینک بازیابی معتبر نیست. لینک تازه درخواست کنید.' : 'برای دیدن فهرست وارد شوید');return}
    if(authenticated)return;
    $('login').hidden=true;$('logout').hidden=false;authenticated=true;
    await refresh(true);panel.hidden=false;
  }
  client.auth.onAuthStateChange((event,session)=>{
    if (event === 'PASSWORD_RECOVERY') recovering = true;
    setTimeout(()=>showSession(session),0);
  });
  $('login').onsubmit=async e=>{
    e.preventDefault();$('loginButton').disabled=true;
    try{const {error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;$('password').value=''}
    catch{statusText('ورود انجام نشد. ایمیل، رمز و اتصال را بررسی کنید.')}
    finally{$('loginButton').disabled=false}
  };
  const connectTelegram = document.createElement('button');
  connectTelegram.textContent = 'اتصال به تلگرام';
  $('reloadBook').after(connectTelegram);
  let telegramLink;
  connectTelegram.onclick = async () => {
    connectTelegram.disabled = true;
    if (telegramLink) telegramLink.remove();
    try {
      const {data, error} = await client.functions.invoke('telegram-price/connect', {body: {}});
      if (error) {
        const details = await error.context?.json?.().catch(() => null);
        throw Error(details?.message || 'اتصال به ربات انجام نشد.');
      }
      const target = new URL(data.link);
      if (target.origin !== 'https://t.me') throw Error('لینک اتصال معتبر نیست.');
      telegramLink = document.createElement('a');
      telegramLink.href = target.href;
      telegramLink.textContent = 'باز کردن ربات در تلگرام';
      telegramLink.target = '_blank';
      telegramLink.rel = 'noopener noreferrer';
      connectTelegram.after(telegramLink);
      statusText('تا ده دقیقه روی «باز کردن ربات در تلگرام» بزن و Start را انتخاب کن.');
    } catch (error) {
      statusText(error.message);
    } finally {
      connectTelegram.disabled = false;
    }
  };
  $('logout').onclick=async()=>{if(busy)return;await client.auth.signOut({scope:'local'})};
  setInterval(()=>refresh(),5000);
  window.addEventListener('focus',()=>refresh());
  window.addEventListener('online',()=>refresh());
  document.addEventListener('visibilitychange',()=>refresh());
}
document.querySelectorAll('#productForm,#supplierForm').forEach(f=>f.addEventListener('input',()=>{dirty=true}));
$('reloadBook').onclick=()=>{if(!busy && (!dirty || confirm('فرم در حال ویرایش کنار گذاشته شود؟'))){clearDrafts();refresh(true)}};
start();
