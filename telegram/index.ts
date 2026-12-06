import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {fields,sample,normalize,parse,missing,complete,merge} from './entry.js';
const url=Deno.env.get('SUPABASE_URL')!;
const token=Deno.env.get('TELEGRAM_BOT_TOKEN');
const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
const access=()=>db.from('telegram_price_access');
const cors={'Access-Control-Allow-Origin':'https://farzi99.github.io','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
const help='برای ثبت قیمت، مشخصات را مثل این نمونه بفرست:\n'+sample+'\nبرای جست‌وجو بنویس: قیمت مقوای ماکت';
async function telegram(method:string,body={}) {
  const res=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await res.json();
  if(!data.ok) throw Error('Telegram request failed');
  return data.result;
}
const send=(chat:number,text:string,markup?:unknown)=>telegram('sendMessage',{chat_id:chat,text,reply_markup:markup});
async function fetchBook(owner:string) {
  const {data}=await db.from('price_books').select('book,revision').eq('owner_id',owner).maybeSingle().throwOnError();
  return data??{revision:0,book:{products:[],suppliers:[],quotes:[]}};
}
const formatted=(n:number)=>n.toLocaleString('fa-IR')+' تومان';
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return reply({},405);
  const connect=new URL(req.url).pathname.endsWith('/connect');
  try {
    let owner;
    if(connect){
      const bearer=req.headers.get('Authorization')?.replace(/^Bearer /,'');
      if(!bearer)return reply({},401);
      const {data:{user}}=await db.auth.getUser(bearer);
      if(!user)return reply({},401);
      const {data}=await access().select('owner_id').eq('owner_id',user.id).maybeSingle().throwOnError();
      if(!data)return reply({},403);
      owner=user.id;
    }
    if(!token)return reply({message:'توکن ربات هنوز در تنظیمات پروژه وارد نشده است.'},503);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('parsa-price-hook:'+token));
    const secret=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    if(connect){
      const bot=await telegram('getMe');
      await telegram('setWebhook',{url:url+'/functions/v1/telegram-price',secret_token:secret,allowed_updates:['message','callback_query'],max_connections:1});
      const code=crypto.randomUUID();
      await access().update({pair_code:code,pair_until:new Date(Date.now()+600000).toISOString()}).eq('owner_id',owner).throwOnError();
      return reply({link:'https://t.me/'+bot.username+'?start='+code});
    }
    if(req.headers.get('X-Telegram-Bot-Api-Secret-Token')!==secret)return reply({},403);
    const update=await req.json();
    const cb=update.callback_query;
    const msg=cb?.message??update.message;
    const chat=msg?.chat?.id;
    if(msg?.chat?.type!=='private'||chat!==(cb?.from??msg?.from)?.id)return reply({});
    const text=String(update.message?.text??'').trim();
    if(/^\/start [0-9a-f-]{36}$/.test(text)){
      const {data}=await access().update({chat_id:chat,pair_code:null,pair_until:null,draft:null,last_message:0})
        .eq('pair_code',text.slice(7)).gt('pair_until',new Date().toISOString()).select('owner_id').maybeSingle().throwOnError();
      await send(chat,data?'اتصال برقرار شد.\n'+help:'لینک اتصال تازه را از داخل برنامه بگیر.');
      return reply({});
    }
    const {data:account}=await access().select('owner_id,draft,last_message').eq('chat_id',chat).maybeSingle().throwOnError();
    if(!account){await send(chat,'در سایت پارسا آرت وارد حساب شو و «اتصال به تلگرام» را بزن.');return reply({});}
    if(cb){
      await telegram('answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
      const [action,id]=String(cb.data).split(':');
      if(!account.draft||String(account.last_message)!==id){await send(chat,'این پیش‌نویس بسته شده است.');return reply({});}
      if(action==='edit'){
        await access().update({draft:null}).eq('chat_id',chat).eq('last_message',Number(id)).throwOnError();
        await send(chat,'متن اصلاح‌شده را کامل بفرست.\n'+sample);
      }else if(action==='save'&&!missing(account.draft)){
        const {book,revision}=await fetchBook(account.owner_id);
        if(!merge(book,account.draft)){await send(chat,'چند کالای هم‌نام با همین سایز و واحد پیدا شد. این قیمت را از وب ثبت کن.');return reply({});}
        const {data}=await db.rpc('confirm_telegram_price',{p_chat:chat,p_message:Number(id),p_book:book,p_revision:revision}).throwOnError();
        await send(chat,data==='saved'?'ذخیره شد. قیمت در فهرست وب هم ثبت شد.':data==='conflict'?'فهرست وب همین لحظه تغییر کرد. دوباره «ثبت» را بزن.':'این پیش‌نویس بسته شده است.');
      }
      return reply({});
    }
    if(!text||text.startsWith('/')){await send(chat,help);return reply({});}
    if (/^قیمت\s+/.test(text) && !/[،,\n]/.test(text) && (!account.draft || !missing(account.draft))) {
      const {book}=await fetchBook(account.owner_id);
      const q=normalize(text.replace(/^قیمت\s+/,''));const lines=[];
      for(const p of book.products.filter(p=>normalize(p.name).includes(q))){
        for(const price of p.prices){const supplier=book.suppliers.find(s=>s.id===price.sid);
          lines.push([p.name,p.size,supplier?.name,formatted(price.cost)].filter(Boolean).join(' · '));}
      }
      await send(chat,lines.join('\n').slice(0,4000)||'کالایی با این نام پیدا نشد.');return reply({});
    }
    if(msg.message_id<account.last_message)return reply({});
    const key=account.draft&&missing(account.draft);
    const d=msg.message_id===account.last_message?account.draft:key?complete(account.draft,key,text):parse(text);
    if(!d)return reply({});
    if(msg.message_id>account.last_message)
      await access().update({draft:d,last_message:msg.message_id}).eq('chat_id',chat).lt('last_message',msg.message_id).throwOnError();
    const needed=missing(d);
    if(needed)await send(chat,fields[needed]+' را بفرست.');
    else await send(chat,[d.name,d.size,'تأمین‌کننده: '+d.supplier,'هر '+d.unit+' '+formatted(d.cost)].filter(Boolean).join('\n'),{inline_keyboard:[[{text:'ثبت',callback_data:'save:'+msg.message_id},{text:'ویرایش',callback_data:'edit:'+msg.message_id}]]});
    return reply({});
  }catch{return reply({message:'ارتباط برقرار نشد. دوباره تلاش کنید.'},502);}
});