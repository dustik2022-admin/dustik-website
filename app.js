// 1) Дар Supabase: Project Settings -> API, ин ду қиматро гузор.
// Anon/publishable key барои frontend аст. Service role key-ро ҲЕҶ ГОҲ ин ҷо нагузор.
const SUPABASE_URL = "PASTE_YOUR_SUPABASE_PROJECT_URL";
const SUPABASE_ANON_KEY = "PASTE_YOUR_SUPABASE_ANON_KEY";

const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("PASTE_") && !SUPABASE_ANON_KEY.includes("PASTE_");
const db = configured && window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser = null, isAdmin = false, products = [], selectedCategory = "all";
let cart = JSON.parse(localStorage.getItem("ryde_cart") || "[]");

const $ = (s) => document.querySelector(s);
const money = (n) => `${Number(n).toFixed(2)} TJS`;
function toast(message){const el=$("#toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2800)}
function escapeHtml(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function saveCart(){localStorage.setItem("ryde_cart",JSON.stringify(cart));$("#cart-count").textContent=cart.reduce((n,x)=>n+x.qty,0)}
function renderProducts(){
  const q=$("#search").value.toLowerCase();
  const shown=products.filter(p=>(selectedCategory==="all"||p.category===selectedCategory)&&(`${p.name} ${p.category} ${p.description||""}`.toLowerCase().includes(q)));
  $("#products").innerHTML=shown.length?shown.map(p=>`<article class="product">
    <img src="${escapeHtml(p.image_url||"")}" alt="${escapeHtml(p.name)}" onerror="this.style.display='none'">
    <div class="product-info"><h3>${escapeHtml(p.name)}</h3><p>${escapeHtml(p.category)} ${p.color?`· ${escapeHtml(p.color)}`:""}</p><p>${escapeHtml(p.description||"")}</p><p>Размеры: ${escapeHtml(p.sizes||"уточняйте")}</p><div class="price">${money(p.price)}</div><button class="primary add-cart" data-id="${p.id}">Ба сабад илова кардан</button>${isAdmin?`<button class="outline delete-product" data-id="${p.id}">Удалить</button>`:""}</div></article>`).join(""):'<div class="empty">Товаров пока нет. Загляни позже.</div>';
}
async function loadProducts(){
  if(!db){$("#products").innerHTML='<div class="empty">Сначала настрой Supabase в файле app.js и выполни schema.sql.</div>';return}
  const {data,error}=await db.from("products").select("*").eq("is_active",true).order("created_at",{ascending:false});
  if(error){toast("Ошибка загрузки товаров");console.error(error);return}
  products=data||[];renderProducts();
}
function renderCart(){
  $("#cart-items").innerHTML=cart.length?cart.map(x=>`<div class="order-row">${escapeHtml(x.name)} × ${x.qty} — ${money(x.price*x.qty)} <button class="outline remove-cart" data-id="${x.id}">Убрать</button></div>`).join(""):"<p class='muted'>Корзина пуста.</p>";
  $("#cart-total").textContent=money(cart.reduce((s,x)=>s+x.price*x.qty,0));
}
async function refreshSession(){
  if(!db)return;
  const {data}=await db.auth.getSession();currentUser=data.session?.user||null;
  isAdmin=false;
  if(currentUser){const {data:profile}=await db.from("profiles").select("role").eq("id",currentUser.id).maybeSingle();isAdmin=profile?.role==="admin"}
  $("#auth-open").textContent=currentUser?(isAdmin?"Админ":"Аккаунт"):"Войти";
  $("#admin").classList.toggle("hidden",!isAdmin);
  if(isAdmin)loadAdminOrders();
  renderProducts();
}
async function loadAdminOrders(){
  const {data,error}=await db.from("orders").select("id,customer_name,phone,total,payment_method,status,created_at").order("created_at",{ascending:false}).limit(20);
  if(error){$("#admin-orders").textContent="Не удалось загрузить заказы.";return}
  $("#admin-orders").innerHTML=data?.length?data.map(o=>`<div class="order-row"><b>#${o.id.slice(0,8)}</b> · ${escapeHtml(o.customer_name)} · ${money(o.total)}<br><small>${escapeHtml(o.phone)} · ${escapeHtml(o.payment_method)} · ${escapeHtml(o.status)}</small></div>`).join(""):"Пока нет заказов.";
}
$("#auth-open").addEventListener("click",()=>{if(!db){toast("Сначала настрой Supabase в app.js");return}$("#auth-dialog").showModal()});
$("#phone-form").addEventListener("submit",async e=>{e.preventDefault();const phone=$("#phone").value.trim();const {error}=await db.auth.signInWithOtp({phone});$("#auth-message").textContent=error?error.message:"SMS-код отправлен. Проверь телефон.";if(!error)$("#otp-form").classList.remove("hidden")});
$("#otp-form").addEventListener("submit",async e=>{e.preventDefault();const {error}=await db.auth.verifyOtp({phone:$("#phone").value.trim(),token:$("#otp").value.trim(),type:"sms"});$("#auth-message").textContent=error?error.message:"Вход выполнен.";if(!error){await refreshSession();setTimeout(()=>$("#auth-dialog").close(),700)}});
$("#sign-out").addEventListener("click",async()=>{await db.auth.signOut();currentUser=null;isAdmin=false;$("#admin").classList.add("hidden");toast("Вы вышли из аккаунта");renderProducts();$("#auth-open").textContent="Войти"});
$("#product-form").addEventListener("submit",async e=>{e.preventDefault();if(!isAdmin)return toast("Нет прав администратора");const f=new FormData(e.currentTarget);const item={name:f.get("name").trim(),category:f.get("category").trim(),price:Number(f.get("price")),sizes:f.get("sizes").trim(),color:f.get("color").trim(),image_url:f.get("image_url").trim()||null,description:f.get("description").trim(),is_active:true};const {error}=await db.from("products").insert(item);if(error){toast(error.message);return}e.currentTarget.reset();toast("Товар добавлен");await loadProducts()});
$("#products").addEventListener("click",async e=>{const add=e.target.closest(".add-cart");if(add){const p=products.find(x=>x.id===add.dataset.id);const old=cart.find(x=>x.id===p.id);old?old.qty++:cart.push({id:p.id,name:p.name,price:Number(p.price),qty:1});saveCart();toast("Добавлено в корзину")}const del=e.target.closest(".delete-product");if(del&&isAdmin&&confirm("Удалить товар?")){const {error}=await db.from("products").update({is_active:false}).eq("id",del.dataset.id);if(error)toast(error.message);else{toast("Товар удалён из каталога");await loadProducts()}}});
$("#cart-open").addEventListener("click",()=>{renderCart();$("#cart-dialog").showModal()});
$("#cart-items").addEventListener("click",e=>{const b=e.target.closest(".remove-cart");if(b){cart=cart.filter(x=>x.id!==b.dataset.id);saveCart();renderCart()}});
$("#checkout-form").addEventListener("submit",async e=>{e.preventDefault();if(!db)return toast("Сначала настрой Supabase");if(!cart.length)return toast("Корзина пуста");const f=new FormData(e.currentTarget);const method=f.get("payment_method");if(method==="online"){toast("Онлайн-оплата пока не подключена. Выбери наличные.");return}if(!currentUser){toast("Сначала войди по номеру телефона");$("#cart-dialog").close();$("#auth-dialog").showModal();return}
  const total=cart.reduce((s,x)=>s+x.price*x.qty,0);
  const {data:order,error}=await db.from("orders").insert({user_id:currentUser.id,customer_name:f.get("customer_name"),phone:f.get("phone"),address:f.get("address"),payment_method:"cash",total,status:"new"}).select().single();
  if(error){toast(error.message);return}
  const rows=cart.map(x=>({order_id:order.id,product_id:x.id,product_name:x.name,quantity:x.qty,unit_price:x.price}));
  const result=await db.from("order_items").insert(rows);
  if(result.error){toast("Заказ создан, но состав заказа не сохранился. Свяжись с администратором.");console.error(result.error);return}
  cart=[];saveCart();renderCart();e.currentTarget.reset();$("#cart-dialog").close();toast("Заказ принят! Администратор свяжется с тобой.");if(isAdmin)loadAdminOrders();
});
$("#search").addEventListener("input",renderProducts);
$("#categories").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;selectedCategory=b.dataset.category;document.querySelectorAll(".chip").forEach(x=>x.classList.toggle("active",x===b));renderProducts()});
saveCart();renderCart();
if(db){refreshSession();loadProducts();db.auth.onAuthStateChange(()=>setTimeout(refreshSession,0))}
else {$("#products").innerHTML='<div class="empty">Supabase пока подключен нест. Открой README.md и настрой проект.</div>'}
