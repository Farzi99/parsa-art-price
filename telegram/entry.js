export const fields = {name:'نام کالا', supplier:'تأمین‌کننده', unit:'واحد', cost:'قیمت به تومان'};
export const sample = 'مقوای ماکت سفید، سایز ۵۰×۷۰، تأمین‌کننده نجفی، هر برگ ۸۵ هزار تومان';
export function normalize(text) {
  return String(text ?? '').trim().replace(/[۰-۹٠-٩]/g, c => String((c.charCodeAt(0) & 15))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\s]+/g,' ').replace(/٫/g,'.');
}
function money(text) {
  const match = normalize(text).replace(/(?<=\d)[٬,](?=\d{3}(?:\D|$))/g,'').match(/^(\d+(?:\.\d+)?)\s*(هزار|میلیون)?\s*(تومان|تومن|ریال)?$/);
  if (!match) return null;
  const amount = Number(match[1]) * ({هزار:1000,میلیون:1000000}[match[2]] || 1) / (match[3]==='ریال'?10:1);
  return Number.isSafeInteger(amount) && amount>0 ? amount : null;
}
export function parse(text) {
  const d = {};
  const parts = normalize(text.replace(/\n/g,'،')).replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'').split(/[،,\n;؛]/);
  for (const part of parts.map(p=>p.trim()).filter(Boolean)) {
    const label = part.match(/^(نام کالا|کالا|سایز|اندازه|ت[اأ]مین ?کننده|فروشنده|واحد|قیمت|بها)\s*[:：]?\s+(.+)$/);
    if (label) {
      const [,key,value] = label;
      if (/^(قیمت|بها)$/.test(key)) d.cost=money(value);
      else if (/^(کالا|نام کالا)$/.test(key)) d.name=value;
      else if (/^(سایز|اندازه)$/.test(key)) d.size=value;
      else if (key==='واحد') d.unit=value;
      else d.supplier=value;
      continue;
    }
    const per = part.match(/^هر\s+(.+?)(?:\s+(\d.*))?$/);
    if (per) { d.unit=per[1]; if(per[2]) d.cost=money(per[2]); }
    else if (money(part)) d.cost=money(part);
    else if (!d.name) d.name=part;
  }
  return d;
}
export const missing = d => Object.keys(fields).find(k=>!d[k]);
export function complete(d, key, text) {
  return {...d,[key]:key==='cost'?money(text):normalize(text)};
}
export function merge(book,d) {
  const same=(a,b)=>normalize(a).toLowerCase()===normalize(b).toLowerCase();
  let supplier=book.suppliers.find(s=>same(s.name,d.supplier));
  if (!supplier) { supplier={id:crypto.randomUUID(),name:d.supplier,phone:'',note:''};book.suppliers.push(supplier); }
  const matches=book.products.filter(p=>same(p.name,d.name)&&same(p.size,d.size)&&same(p.unit,d.unit));
  if(matches.length>1) return false;
  let product=matches[0];
  if(!product){product={id:crypto.randomUUID(),name:d.name,size:d.size||'',unit:d.unit,category:'',note:'',prices:[]};book.products.unshift(product);}
  const price=product.prices.find(p=>p.sid===supplier.id);
  const date=new Date().toISOString();
  if(price){book.quotes.push({...price,product:product.name,recorded:date});Object.assign(price,{prev:price.cost,cost:d.cost,date});}
  else product.prices.push({sid:supplier.id,cost:d.cost,prev:null,date});
  return true;
}