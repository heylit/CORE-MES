// @ts-check
/* ================= Plan motoru v2: çekirdek ================= */
/* 1477 a: ufuk (gün) ve dilim (saat) sistem ayarındandır (plan.motor-ufuk-gun, plan.motor-dilim-dk); sunucu çalışmanın w.ufukGun ve w.dilimDk alanlarıyla verir.
   Verilmezse ya da sınır dışındaysa 120 gün (1681 b) ve 15 dk. Derleme her girdide yeniden kurar; bağlam tek girdiyle çalışır. */
const UFUK_VARSAYILAN=120,UFUK_ENAZ=28,UFUK_ENCOK=182,DILIM_DK=[15,30],TAKVIM_ENCOK=730;
/* 3484 c (3457-3 a değişir): ufka sığmayan emir için ufuk uzar. Motor takvimi ufkun iki katı kurar (HDAYS); UFUK ayardaki gündür.
   UFUK'tan sonraki çalışma saati iş kaydında ufukDisi'dir, tarihleri gerçektir.
   3501 a (3484 c değişir): takvim ufkun iki katında durmaz. Hesap, adımı takvim bittiği için yerleştiremezse takvimi büyütüp baştan kurar
   (TAKVIM_ISTENEN; Kokpit hesabında degerlendir.js, canlı plan ve kıyasta takvimliCoz), en çok TAKVIM_ENCOK güne kadar. Büyük takvim her
   hesapta kurulmaz: dilim tabloları takvim boyuncadır, boşuna büyütmek her hesabı yavaşlatır. */
let SL=0.25, UFUK=UFUK_VARSAYILAN, HDAYS=UFUK*2, NS=HDAYS*24/SL, TAKVIM_ISTENEN=0;
function olcekKur(w){const o=w||{},u=Math.round(+o.ufukGun),d=+o.dilimDk;
  UFUK=u>=UFUK_ENAZ&&u<=UFUK_ENCOK?u:UFUK_VARSAYILAN;HDAYS=Math.min(TAKVIM_ENCOK,Math.max(UFUK*2,TAKVIM_ISTENEN));
  SL=(DILIM_DK.includes(d)?d:15)/60;NS=Math.round(HDAYS*24/SL);}
/* Sonraki derleme için takvimi iki katına çıkarır; üst sınırdaysa false. */
function takvimBuyut(){if(HDAYS>=TAKVIM_ENCOK)return false;TAKVIM_ISTENEN=Math.min(TAKVIM_ENCOK,HDAYS*2);return true;}
function takvimSifirla(){TAKVIM_ISTENEN=0;}
/* Bağlamın takvimi (gün). Çözümden sonra okunur; çözümün nedenini ayrı bağlamda ölçen derleme aynı takvimi takvimIste ile kurar. */
function takvimGunu(){return HDAYS;}
function takvimIste(gun){const g=Math.round(+gun);if(g>0)TAKVIM_ISTENEN=Math.min(TAKVIM_ENCOK,g);}
/* Taban plan büyümüş takvimle kurulmuş olabilir: takvim en baştan o planın son bitişini kapsar. Yoksa planı izleyen çözüm ötedeki adımı
   yerleştiremez, elle taşıma da o adımın yerini ufuk dışı sayar. */
function takvimPlanaGore(w,ops){olcekKur(w);let son=0;for(const id in ops||{}){const C=+ops[id].C;if(isFinite(C)&&C>son)son=C;}
  while(son>HDAYS*24&&takvimBuyut())olcekKur(w);}
const GUN=['pzt','sal','car','per','cum','cmt','paz'];
const GUN_AD={pzt:'Pzt',sal:'Sal',car:'Çar',per:'Per',cum:'Cum',cmt:'Cmt',paz:'Paz'};
const PW={1:4,2:2,3:1};
/* 35 b: bölünen siparişin parçası siparişin adet payını taşır (pay); gecikmesi ve cezası o payla sayılır, parçalar siparişi birden çok saymaz */
function isPayi(j){return j.pay>0&&j.pay<1?+j.pay:1;}
/* 1461 a: siparişin gecikme cezası tutarın günlük yüzdesi (parçanın geliri zaten payıyla oranlıdır), tavan tutarın yüzdesi.
   1500 a: tavan girilmemişse tek varsayılan %10'dur; sayfanın bedel ayarı (durum.js AG0.tavan) da bunu okur, iki taraf aynı cezayı verir. */
const CEZA_TAVANI_VARSAYILAN=10;
function siparisCezasi(j,T){const p=T/24*j.gelir*j.cezaOran/100,t=j.cezaTavan!=null?+j.cezaTavan:CEZA_TAVANI_VARSAYILAN;return Math.min(p,j.gelir*t/100);}
function isAgirligi(j){return (PW[j.oncelik]||1)*isPayi(j);}
const W0={amac:'sirali',rule:'atcs',alpha:.3,ceza:150,cezaPuan:10,ayarPuan:2,mu:15,lam:400,famK:.3,mat:'uyari',dondurma:4,
  k1:2,k2:.6,otoKabul:false,mesaiHafta:8,lnsMs:2000,iyiMs:3000,tampon:true,tamponZ:1.28,acilPay:.05,otoDegisim:6,mcN:40,mcSigma:.15,mcAriza:true,l2Ms:1500};
const clone=o=>JSON.parse(JSON.stringify(o));

/* ---- zaman ---- */
function baseMs(D){const [y,m,d]=D.meta.baslangic.split('-').map(Number);return Date.UTC(y,m-1,d);}
function parseT(D,s){if(s==null||s==='')return null;if(typeof s==='number')return s;
  const m=String(s).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);if(!m)return null;
  return (Date.UTC(+m[1],+m[2]-1,+m[3],m[4]?+m[4]:0,m[5]?+m[5]:0)-baseMs(D))/3600000;}
/* Plan dakikaya yuvarlı yazılır (planAni) ve dakikayla gösterilir: sıra denetiminde bitiş ile başlangıç aynı dakikadaysa sınır eşittir, ihlal
   sayılmaz (yarı açık aralık). Saniye farkı ve kayan nokta payı ihlal çıkarmaz. */
function dkSayi(t){return Math.round(t*60);}
function fmtDT(D,t){if(t==null||!isFinite(t))return '—';const dt=new Date(baseMs(D)+t*3600000);
  const p=n=>String(n).padStart(2,'0');return `${p(dt.getUTCDate())}.${p(dt.getUTCMonth()+1)} ${GUN_AD[GUN[(dt.getUTCDay()+6)%7]]} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}`;}
function isoT(D,t){const dt=new Date(baseMs(D)+t*3600000);const p=n=>String(n).padStart(2,'0');return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth()+1)}-${p(dt.getUTCDate())} ${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}`;}
function wdOf(D,d){const dt=new Date(baseMs(D)+d*86400000);return GUN[(dt.getUTCDay()+6)%7];}
const hm=s=>{const [h,m]=String(s).split(':').map(Number);return h+(m||0)/60;};
/* 4931: vardiya düzeni ileri bir günden başlayarak değişebilir. D'nin kendi alanları bugünün düzenidir; D.donemler ilk günü gelecekte olan
   düzenler (ilk güne göre sıralı, her biri sonrakine kadar geçerli), D.dunkuDuzen bugünkünden farklıysa dünün düzenidir (dünden sarkan gece
   vardiyası onunla sayılır). Vardiya başladığı günün düzenindedir. Dönen işlev günün dönemini verir; bugünün düzeniyse null. */
function donemSecici(D){const gunNo=x=>Math.floor(parseT(D,x.ilkGun)/24),l=(D.donemler||[]).map(x=>[gunNo(x),x]),dun=D.dunkuDuzen?[gunNo(D.dunkuDuzen),D.dunkuDuzen]:null;
  if(!l.length&&!dun)return ()=>null;
  return d=>{if(dun&&dun[0]===d)return dun[1];let r=null;for(const [g,x] of l){if(g>d)break;r=x;}return r;};}
/* Günün vardiyaları ve çalışma günleri; d verilmezse bugünün düzeni. */
function gunDuzeni(D,d){return (d==null?null:donemSecici(D)(d))||D;}
/* Tezgâhın haftası ve kendi vardiyaları, kişinin vardiyası: dönemde satırı olmayan (motorun kendi eklediği) tezgâh ve kişi bugünküyle kalır. */
function tezgahDuzeni(dn,m){return (dn&&dn.tezgahlar&&dn.tezgahlar[m.id])||m;}
function kisiVardiyasi(dn,p){const y=dn&&dn.personel;return y&&Object.hasOwn(y,p.id)?y[p.id]:p.vardiya;}
/* Bugünün düzeni, ileri dönemler ve dün; düzene uygulanan her değişiklik hepsine uygulanır. */
const duzenleri=D=>[D,...(D.donemler||[]),...(D.dunkuDuzen?[D.dunkuDuzen]:[])];
/* 2510 a: ek mesainin saati, bedeli ve haftalık bütçesi molası düşülmüş vardiya süresinden sayılır (tezgâh da molada çalışmaz, compile) */
function vardiyaNetSaat(D,id,gun){const v=(gunDuzeni(D,gun).vardiyalar||[]).find(x=>x.id===id);if(!v)return 0;const a=hm(v.bas);let b=hm(v.bit);if(b<=a)b+=24;let h=b-a;
  for(const m of v.molalar||[]){let x=hm(m.bas),y=hm(m.bit);if(x<a)x+=24;if(y<=x)y+=24;h-=Math.max(0,Math.min(y,b)-Math.max(x,a));}return Math.max(0,h);}
/* 2510 a: mesai çarpanı her ek mesaide uygulanır (plan TL ayarı, durum.js YM0 ile aynı varsayılan) */
const MESAI_CARPANI=1.5;
/* termini girilmemiş fasonun dönüş süresi (gün): uretim-emirleri FASON_VARSAYILAN_GUN ile aynı (B-2483-11: sunucu çözümü, sayfa motoru ve
   fasoncu kartı aynı değeri kullanır) */
const FASON_VARSAYILAN_GUN=7;
/* 3355 a: firması belirlenmemiş fason adımın hattı. Adım yine yerleşir; dönüş süresi adımın termin günü, yoksa motor ayarının fason süresi
   (w.fasonGun), açık siparişin firma tarihi varsa o (kancalar.js tFason) */
const FASON_BELIRSIZ='~belirsiz';
const FASON_BELIRSIZ_AD='Firma belirlenmedi';
/* firmasız fason adımın notundaki süre kaynağı (teklif ve Kokpit uyarısı aynı dili kullanır) */
function fasonSureMetni(r){const g=Math.round((r.C-r.S)/24);
  return r.gk==='siparis'?'satın alma siparişindeki tarihle':r.gk==='termin'?'girilen dönüş termini ile':r.gk==='rota'?`rotadaki ${g} gün ile`:`${g} gün ile (Motor ayarları > Fason süresi)`;}
/* 4362: dış kontrol adımı (rotada ya da emirde kaynaksız kalite adımı) fason gibi gün beklemesidir: hemen çıkan, kapasitesiz hat; süresi
   adımın termin günü, yoksa motor ayarının fason süresi. Firma aranmaz, firma uyarısı ve fason fiyatı yoktur. */
const FASON_DIS_KONTROL='~dis-kontrol';
const FASON_DIS_KONTROL_AD='Dış kontrol';
function disKontrolHatti(w){return Object.assign(fasonBelirsizi(w),{id:FASON_DIS_KONTROL,ad:FASON_DIS_KONTROL_AD,disKontrol:true});}
/* sunucu çözümü dış kontrol adımına kendi hattını kurar (emirler.js); hat disKontrol işaretini taşır, maliyet ve teklif onu fiyat aramaz */
const disKontrolHattiMi=f=>!!(f&&(f.disKontrol||f.id===FASON_DIS_KONTROL));
/* 4366 a: adımdan sonraki bekleme (kuruma, soğuma, dinlenme; rotada beklemeDk) adetten bağımsız, tezgâhsız takvim süresidir: adımın ardından
   kendi hattında (FASON_BEKLEME, hemen çıkan, kapasitesiz) sentetik bir işlem olur (kimlik sipariş.'b'+adım), ardılın bağı ona bekleyen
   olarak geçer (akışlı devir beklemeyle kalkar: bekleme bütün partiden sonradır). Gece ve tatil akar; tezgâh beklemede boştur. Satın
   alınmaz: fiyat, fason uyarısı ve katkı onu saymaz (satinAlinmazHatMi). Bitmiş adımın kalan beklemesi henüz yoktur (sonraki dilim). */
const FASON_BEKLEME='~bekleme';
const FASON_BEKLEME_AD='Bekleme';
const satinAlinmazHatMi=f=>disKontrolHattiMi(f)||!!(f&&(f.satinAlinmaz||f.id===FASON_BEKLEME));
function fasonBelirsizi(w){const g=w&&+w.fasonGun>0?+w.fasonGun:FASON_VARSAYILAN_GUN;return {id:FASON_BELIRSIZ,ad:FASON_BELIRSIZ_AD,hemen:true,sureGun:g,kapasite:null};}
/* Gönderilmiş fason (5186): süresi (saat) gidişinden sayılır, geçtiyse beklenmez */
const gidistenDonus=(r,sure,c,now)=>r+Math.max(0,c.gidis+sure-now);
/* 4381 a: fasonun dönüş süresi (gün) adımındır: işlemin günü (c.gun: adımın termin günü, yoksa ayarın fason günü), yoksa hattın süresi,
   yoksa yok; dış kontrolde geçen gün (c.gecen) düşülür; firmaya senaryoda eklenen gecikme (ekGun, olay 'fason') üstüne eklenir */
function donusGunu(c,f,yok){return Math.max(0,(+(c&&c.gun)||+(f&&f.sureGun)||yok)-(+(c&&c.gecen)||0))+(+(f&&f.ekGun)||0);}
function mesaiCarpani(D){const c=D&&D.planTL?+D.planTL.mesaiCarpan:NaN;return c>0?c:MESAI_CARPANI;}
/* B-2483-12: ek mesai haftası pazartesi başlar (sunucu kurallar.ts haftaBasi ile aynı); gün plan başlangıcından sayılır */
function haftaNo(D,gun){return Math.floor((gun+GUN.indexOf(wdOf(D,0)))/7);}

/* ---- pencereler ---- */
function merge(W){W.sort((a,b)=>a[0]-b[0]);const o=[];for(const w of W){if(w[1]<=w[0])continue;if(o.length&&w[0]<=o[o.length-1][1]+1e-9)o[o.length-1][1]=Math.max(o[o.length-1][1],w[1]);else o.push([w[0],w[1]]);}return o;}
function subtract(W,D){if(!D.length)return W;const o=[];for(const [a,b] of W){let segs=[[a,b]];for(const [c,d] of D){const n=[];for(const [x,y] of segs){if(d<=x||c>=y){n.push([x,y]);continue;}if(c>x)n.push([x,c]);if(d<y)n.push([d,y]);}segs=n;}o.push(...segs);}return o;}
function wi(W,t){let lo=0,hi=W.length;while(lo<hi){const m=(lo+hi)>>1;if(W[m][1]<=t+1e-9)lo=m+1;else hi=m;}return lo;}
function openAt(W,t){const i=wi(W,t);return i<W.length?Math.max(W[i][0],t):Infinity;}
function adv(W,t,d){if(d<=1e-9)return t;let i=wi(W,t),cur=t;while(i<W.length){const a=Math.max(W[i][0],cur),b=W[i][1];const take=Math.min(d,b-a);if(take>0){d-=take;cur=a+take;}if(d<=1e-9)return cur;i++;}return Infinity;}
/* adv'nin tersi: t'den geriye d çalışma saati; pencereler yetmezse -Infinity. */
function geriAdv(W,t,d){if(d<=1e-9)return t;let i=wi(W,t);if(i>=W.length||W[i][0]>=t)i--;let cur=t;while(i>=0){const a=W[i][0],b=Math.min(W[i][1],cur);const take=Math.min(d,b-a);if(take>0){d-=take;cur=b-take;}if(d<=1e-9)return cur;i--;}return -Infinity;}
function workIn(W,a,b){let s=0;for(let i=wi(W,a);i<W.length&&W[i][0]<b;i++)s+=Math.max(0,Math.min(b,W[i][1])-Math.max(a,W[i][0]));return s;}
function mask(W){const m=new Uint8Array(NS);for(const [a,b] of W){const k0=Math.max(0,Math.ceil(a/SL-1e-9)),k1=Math.min(NS,Math.floor(b/SL+1e-9));for(let k=k0;k<k1;k++)m[k]=1;}return m;}

/* ---- derleme: takvim, havuz, işlemler ---- */
/** Motorun durumu (st): girdi (D), ayarlar (w), şimdi, plan ve sayfanın eklediği alanlar. Alan adları denetlenir; içerikleri henüz tipsizdir.
    @typedef {object} MotorDurumu
    @property {any} [D]
    @property {any} [w]
    @property {any} [now]
    @property {any} [locks]
    @property {any} [down]
    @property {any} [plan]
    @property {any} [gercek]
    @property {any} [ekMesai]
    @property {any} [cal]
    @property {any} [pref]
    @property {any} [sapma]
    @property {any} [adimEk]
    @property {any} [adimBekle]
    @property {any} [elleBol]
    @property {any} [geride]
    @property {string[]} [beklemeKilit]
    @property {any} [bitti]
    @property {Record<string, number>} [cikarilan] 5388: planlamacının plandan çıkardığı emirler (girdi.js stKur)
    @property {Record<string, number>} [cikanKalan] 5388: başlamış adımlar; emri çıkarılmış olsa da yerinde kalır
    @property {Record<string, number>} [bekleKalan]
    @property {Record<string, number>} [kontrolGecen] 4362: bitmemiş dış kontrol adımında geçen gün
    @property {Record<string, number>} [fasonGidis] 5186: gönderilmiş, dönmemiş fason adımın gidişi (saat)
    @property {any} [wipP]
    @property {any} [sabitYer]
    @property {Record<string, {m: string, S: number}>} [gorulen] 5299: kuyruktaki işin planlamacının gördüğü yeri; sırayı kipi belirler, bu yalnız kilide yetişmeyen öncül içindir
    @property {Record<string, string>} [yersiz] 4869: sunucuda vardiyası tanımsız tezgâhın kuyruğundaki iş -> tezgâhı
    @property {Record<string, number>} [tekPay]
    @property {number} [siraKur] 4824: 1 ise elle sıra plana dayatılır (planı kuran, uygulayan ve iyileştiren hesap)
    @property {Record<string, string>} [elleYer] 5185: bu hesapta istenen elle taşıma (iş -> tezgâh)
    @property {Record<string, {m: string, n: number}>} [istYer] 4818: istasyonda elle sıradaki iş -> tezgâhı ve sırası (w.istSira)
    @property {any} [saGecik]
    @property {any} [ggP]
    @property {any} [ayarsiz]
    @property {any} [PWek]
    @property {any} [seq]
    @property {any} [montaj]
    @property {any} [kol]
    @property {any} [kolDisi]
    @property {Record<string, number>} [matOran]
    @property {any} [ekOncul]
    @property {any} [yHedef]
    @property {any} [tmUyari]
    @property {any} [tmP]
    @property {any} [tmEk]
    @property {any} [eksik]
    @property {any} [ayariOneAl]
    @property {any} [ayarciYok]
    @property {any} [tedSapma]
    @property {any} [ogren]
    @property {any} [boost]
    @property {Record<string, number>} [sira]
    @property {Record<string, 1>} [donukEmir]
    @property {any} [tlAmac]
    @property {any} [merkezHaftalari]
    @property {any} [insanliIstasyonlar]
    @property {any} [ekipUyeleri]
    @property {Record<string, string[]>} [fasonFirma]
*/
/** Derlenmiş girdi (compile): takvim, tezgâh havuzu, işlemler. Alan adları denetlenir; içerikleri henüz tipsizdir.
    @typedef {object} Derleme
    @property {any} st
    @property {any} D
    @property {any} A
    @property {Record<string, any>} M
    @property {any[]} days
    @property {any[]} gen
    @property {Float32Array} capTot
    @property {Float32Array} capAyar
    @property {Uint8Array} ayarTanim
    @property {Record<string, any>} capG
    @property {any[]} PK
    @property {Record<string, any>} FS
    @property {Record<string, any>} AP
    @property {Record<string, any>} [IK]
    @property {Record<string, string>} [IKK]
    @property {Map<string, { eski: number, yeni: number }>} [kilitKaymalari]
    @property {Record<string, {kod: string, metin: string}>} bolme
    @property {Record<string, string[]>} [otoBolunen]
    @property {Record<string, string>} [bekleme] adım -> adımdan sonraki bekleme işlemi (4366 a; bağ kancaları okur, 4375 a)
    @property {Record<string, string[]>} [bolunen] bölünen adım -> payları
    @property {Map<string, { st: any, cx: any }>} [bolmesiz] bölünmeyen adım kümesi -> derlemesi (5194)
    @property {Record<string, any>} [kesik] pencere aramasının çözdüğü işler
    @property {Record<string, string[]>} [pencerePaylari] penceredeki bölünmüş adımların payları
    @property {any[]} ops
    @property {any} byId
    @property {Record<string, any>} jobs
    @property {Record<string, any>} succ
    @property {{ res: Record<string, any>, summ: Record<string, any>, po: any[] }} mat
    @property {any} progRel */
/* 3603: devir kuralı sunucuyla aynıdır (paylasilan/devir-kurali.ts devirPartisi; motor modül ithal edemediği için burada, plan/devir-kurali.test.ts
   ikisini birlikte sınar). Devir adedi ARDILIN bağındadır: ardıl öncülden o kadar adet gelince başlar, son partisi o kadardır. Öncülün ilk partisi
   (lot1) bu yüzden ardılların devir adedinden kurulur (ilkRun); işin kendi devir adedi (tbRun) yalnız onun son partisini belirler (lastLot).
   Boş devir adedi adedin dörtte biridir (transferOran). */
/* 4366 a: tezgâh bir çevrimde k parça işler (rotada çevrimde parça, o.cevrimde); plan çevrim başına sayar: süreyi taşıyan adet k'nın katına
   yukarı yuvarlanır (30 adet, 100'lük çevrim: 100 parçalık süre; 10 adet, 4'lü bağlama: 12). Koşu, devir partisi, ilk parti ve paralel
   payların her biri aynı yardımcıdan geçer; iş emri hedef süresi, OEE ve maliyet doğrusal kalır. Sunucu planı (plan/kurallar.ts sureAdedi)
   aynı kuralı uygular. */
/** @param {any} o @param {number} ad @returns {number} */
/* 4367, 4376 a: AQL kurallı kalite adımında (o.numune: D.opNumune'nin numunesi n, adım adedi N, basamaklar) süre numune başıdır. Lot olan
   adet (adımın tamamı ya da bölünmüş adımın payı; terminal her payı ayrı lot sayar) numunesini tablodan alır; lotun partisi (akışlı devir
   partisi, parti) oranla (n / N, yukarı yuvarlanır). Basamağı olmayan girdi oranla sayılır. Sonra çevrime yuvarlanır. Sunucu planı
   (plan/kurallar.ts numuneliAdet) aynı kuralı uygular. */
/** @param {any} nu @param {number} ad @param {boolean} [parti] @returns {number} */
function numuneAdedi(nu,ad,parti){if(!nu||!(ad>0))return ad;
  if(!parti&&ad===+nu.N)return Math.min(+nu.n,ad);
  if(!parti&&Array.isArray(nu.basamaklar)&&nu.basamaklar.length){let v=ad;for(const [e,n] of nu.basamaklar)if(e<=ad)v=n;return v==null?ad:Math.min(v,ad);}
  return Math.ceil(ad*nu.n/nu.N-1e-9);}
/* 4376 a: AQL lot kuralı olan kalite adımının ardılı lot kararını bekler: akışlı ('o') bağ bekleyen ('b') olur; Kokpit'in örtüşmesi
   (kancalar.js ortusUygula) de bu bağı açmaz. Karar adımın bütün numunesi muayene edilince verilir. Sunucu planı (plan/servis.ts
   icOnculler) aynı kuralı uygular. */
/** @param {any} D @param {string} id @returns {boolean} */
function lotKarariBekler(D,id){const nu=D&&D.opNumune&&D.opNumune[id];return !!(nu&&isFinite(+nu.n)&&+nu.N>0);}
/** @param {any} o @param {number} ad @param {boolean} [parti] @returns {number} */
function sureAdedi(o,ad,parti){const s=numuneAdedi(o&&o.numune,ad,parti);const k=o?Math.floor(+o.cevrimde):NaN;return k>1&&s>0?Math.ceil(s/k-1e-9)*k:s;}
/** @param {any} [devirAdedi] @param {number} [adet] @param {any} [yedekOran] @returns {number} */
function devirPartisi(devirAdedi,adet,yedekOran){
  if(!(adet>0))return 0;
  const istenen=devirAdedi!=null&&isFinite(+devirAdedi)&&+devirAdedi>0?+devirAdedi:Math.ceil(adet*(yedekOran||.25));
  return Math.min(adet,Math.max(1,istenen));}
/* Öncülün ilk devir partisinin süresi: akışlı ('o') ardılların en büyük devir partisi; akışlı ardılı yoksa kendi devir adedi (lot1'i kimse okumaz,
   plan kaydında eski değer kalır). Ardıl bağları derlemeden sonra kancalarca (ortusUygula, kolBagiUygula) değişebildiğinden ilk kullanımda okunur. */
/** @param {any} [o] @param {any} [c] @param {Derleme} [cx] */
function ilkRun(o,c,cx){
  if(o.ilkAdet===undefined){let q=null;
    for(const [sid,t] of (cx.succ&&cx.succ[o.id])||[]){if(t!=='o')continue;const s=cx.byId[sid];if(!s)continue;const v=devirPartisi(s.devirAdedi,o.adet,cx.A.transferOran);if(q==null||v>q)q=v;}
    o.ilkAdet=q==null?devirPartisi(o.devirAdedi,o.adet,cx.A.transferOran):q;}
  return sureAdedi(o,o.ilkAdet,true)*c.cyc;}
/* 5185: adıma elle ya da sahada verilen tezgâhlar; bölünmüş adımın payları kendi kimlikleriyle de (id~2) kilitlenir. */
/** @param {any} st @param {string} id @returns {Set<string>} */
function elleYerleri(st,id){const l=new Set(),ekle=(/** @type {any} */m)=>{if(m!=null&&typeof m!=='object')l.add(String(m));};
  for(const t of [st.locks,st.pref,st.istYer,st.sabitYer,st.elleYer])for(const k in t||{})if(k===id||k.startsWith(id+'~')){const y=t[k];ekle(y&&typeof y==='object'?y.m:y);}
  const g=(st.gercek||{})[id],e=(st.elleBol||{})[id];if(g){ekle(g.m);for(const m in g.paylar||{})ekle(m);}
  if(Array.isArray(e))for(const p of e)ekle(p&&p.m);
  return l;}
/* Emirde yeri değişen adım (siparişin adimYeri'ndeki fark, girdi.js rrCevir) ürünün adımının yerine geçer. */
/** @param {any} j @param {any} adim @returns {any} */
const emirAdimi=(j,adim)=>j.adimYeri&&j.adimYeri[adim.k]?{...adim,...j.adimYeri[adim.k]}:adim;
/* 5793: aynı istekte art arda derlemeler (girdi hazırlığı, sonra çözüm girdisi) aynı takvimi okur; pencereler takvim değişmedikçe saklanır.
   Sayfada ek mesai ve duruş denendikçe büyür; sınırı aşınca baştan başlar. */
/** @type {any} */
let PENCERE_BELLEGI=null;
/** @param {any} D @returns {Map<string,any>} */
function pencereBellegi(D){const a=JSON.stringify([HDAYS,SL,D.meta,D.vardiyalar,D.calismaGunleri,D.tatiller,D.dunkuDuzen||null,D.donemler||null]);
  if(!PENCERE_BELLEGI||PENCERE_BELLEGI.a!==a||PENCERE_BELLEGI.l.size>1000)PENCERE_BELLEGI={a,l:new Map()};return PENCERE_BELLEGI.l;}
/** @param {MotorDurumu} st @returns {Derleme} */
function compile(st){olcekKur(st.w);
  const D=st.D,A=D.ayarlar;
  const sec=donemSecici(D),saatler=new Map();
  const vsOf=dn=>{let y=saatler.get(dn);if(!y)saatler.set(dn,y=Object.fromEntries((dn||D).vardiyalar.map(v=>[v.id,{bas:hm(v.bas),bit:hm(v.bit),mol:(v.molalar||[]).map(x=>[hm(x.bas),hm(x.bit)])}])));return y;};
  const tatil=new Set((D.tatiller||[]).map(s=>Math.floor(parseT(D,s)/24)));
  const gunBilgi=d=>{const wd=wdOf(D,d);const dn=sec(d);return {wd,tatil:tatil.has(d),vard:tatil.has(d)?[]:((dn||D).calismaGunleri[wd]||[]),dn};};
  const days=[];for(let d=0;d<HDAYS;d++)days.push(gunBilgi(d));
  /* 741 a: başlangıç gününden önceki günün gece vardiyası gece yarısını aşar; 0'dan sonraki kısmı da çalışma saatidir (gece önceki günün
     vardiyasının devamıdır). d=-1 yalnız bu kuyruk için sayılır, pencere 0'da kesilir. */
  const dun=gunBilgi(-1),gun=d=>d<0?dun:days[d];
  const vsAt=d=>vsOf(d>=-1&&d<HDAYS?gun(d).dn:sec(d));
  const kes=w=>w&&w[1]>1e-9?[Math.max(0,w[0]),w[1]]:null;
  const inst=(d,sid)=>{const v=vsAt(d)[sid];if(!v)return null;const a=d*24+v.bas;let b=d*24+v.bit;if(b<=a)b+=24;return kes([a,b]);};
  /* 168 b: vardiyanın molaları; gece vardiyasında vardiya başından önceki saat ertesi güne düşer. Mola yalnız kendi vardiyasından düşülür:
     aynı saatte açık başka vardiya tezgâhı çalıştırır. Işıksız tezgâh molada da işler (rw). */
  const molalar=(d,sid)=>{const v=vsAt(d)[sid];if(!v||!v.mol.length)return [];return v.mol.map(([x,y])=>{let a=d*24+x;if(a<d*24+v.bas)a+=24;let b=d*24+y;if(b<=a)b+=24;return [a,b];});};
  const ek=st.ekMesai||[];
  const M={},pencereler=pencereBellegi(D),duzenler=[...new Set([dun.dn,...days.map(x=>x.dn)])];
  for(const m of D.tezgahlar){
    /* 3601: kişinin el tezgâhı (kisi-) yalnız kendi vardiyasında çalışır; listesi boşsa tesisin bütün vardiyalarına düşmez (sunucu da vardiyasız kişiyi yerleştirmez). Kimlikler metne çevrilip karşılaştırılır (sayı ve metin aynı vardiyadır). */
    const kendi=new Map(),tdOf=dn=>{let y=kendi.get(dn);if(!y){const t=tezgahDuzeni(dn,m);
      kendi.set(dn,y={hafta:t.hafta,own:t.vardiyalar&&t.vardiyalar.length?new Set(t.vardiyalar.map(String)):String(m.id).startsWith('kisi-')?new Set():null});}return y;},td=d=>tdOf(gun(d).dn);
    /* 650 a: haftası olan tezgâh kendi iş merkezinin gün vardiyalarıyla çalışır; tatil yine kapalıdır */
    const gunu=d=>{const {hafta,own}=td(d),l=hafta?(gun(d).tatil?[]:(hafta[gun(d).wd]||[])):gun(d).vard;return {l,own};};
    /* 5793: penceresi aynı tezgâhlar (aynı vardiya düzeni, ek mesai, duruş ve ışıksızlık) bir kez hesaplanır; süre tezgâh sayısıyla değil düzen
       sayısıyla büyür. Pencereler tezgâha kopyalanır: birini değiştiren ötekini değiştirmez. */
    const dn=tezgahDuruslari(st,m.id).map(x=>[x.from,x.to]);
    const imza=JSON.stringify([duzenler.map(x=>{const {hafta,own}=tdOf(x);return [hafta||null,own?[...own].sort():null];}),!!m.isiksiz,ek.filter(e=>e.m===m.id).map(e=>[e.gun,e.vardiya]),dn.map(String)]);
    let T=pencereler.get(imza);
    if(!T){
    const acik=[];for(let d=-1;d<HDAYS;d++){const {l,own}=gunu(d);for(const sid of l)if(!own||own.has(String(sid)))acik.push([d,sid]);}
    let sw=[];for(const [d,sid] of acik){const w=inst(d,sid);if(w)sw.push(...subtract([w],molalar(d,sid)));}
    for(const e of ek)if(e.m===m.id){const w=inst(e.gun,e.vardiya);if(w)sw.push(...subtract([w],molalar(e.gun,e.vardiya)));}
    sw=merge(sw);
    /* 2785 b: hazırlık tek parçadır; tezgâhın kesintisiz çalıştığı blok vardiyaların molasız birleşimidir (mola hazırlığı bölmez). */
    let sb=[];for(const [d,sid] of acik){const w=inst(d,sid);if(w)sb.push(w);}
    for(const e of ek)if(e.m===m.id){const w=inst(e.gun,e.vardiya);if(w)sb.push(w);}
    let rw=sw;
    if(m.isiksiz){rw=[];for(let d=0;d<HDAYS;d++)if(gunu(d).l.length)rw.push([d*24,d*24+24]);rw=merge(rw.concat(sw));}
    sw=subtract(sw,dn);rw=subtract(rw,dn);sb=subtract(merge(sb),dn);
    pencereler.set(imza,T={sw,rw,sb,smask:mask(sw),rmask:mask(rw)});}
    const kopya=W=>W.map(w=>w.slice());
    const pay=st.w.tampon?Math.min(.35,(m.arizaGun>0?(+m.onarimSaat||0)/(m.arizaGun*24):0)+(+st.w.acilPay||0)):0;
    M[m.id]={...m,sw:kopya(T.sw),rw:kopya(T.rw),sblok:kopya(T.sb),smask:T.smask.slice(),rmask:T.rmask.slice(),opOran:m.opOran==null?1:+m.opOran,verim:m.verim||1,pay};
  }
  /* 4301 (Risk m1): ayarTanim ayarcının vardiya tanımıdır (izin ve eksik düşülmez); "tezgâhta ayarcı hiç yok" kararı bundan verilir,
     izin bitince gelen ayarcı bugünkü yolla (takvim büyür) bulunur. */
  const capTot=new Float32Array(NS),capAyar=new Float32Array(NS),ayarTanim=new Uint8Array(NS),capG={};
  const grups=new Set(D.tezgahlar.map(m=>m.grup));grups.forEach(g=>capG[g]=new Float32Array(NS));
  const devam=new Set((D.devamsizlik||[]).map(x=>x.personel+'@'+Math.floor(parseT(D,x.gun)/24)));
  const devamGunleri=new Set((D.devamsizlik||[]).map(x=>Math.floor(parseT(D,x.gun)/24)));
  const addW=(arr,w,n)=>{const k0=Math.max(0,Math.ceil(w[0]/SL-1e-9)),k1=Math.min(NS,Math.floor(w[1]/SL+1e-9));for(let k=k0;k<k1;k++)arr[k]+=n;};
  /* Vardiyanın ufuktaki pencereleri [gün, pencere]; aynı vardiyadaki herkes bunu okur. */
  /* 4931: kişinin vardiyası dönemden döneme değişebilir; anahtar bugünkü ve her dönemdeki vardiyasıdır. Eski gecesi ile yeni sabahı örtüşen
     kişi örtüşen saatte bir kez sayılır (ortusen). */
  const donemler=[...new Set([dun.dn,...days.map(x=>x.dn)])].filter(Boolean);
  const vardiyaAnahtari=p=>donemler.length?JSON.stringify([p.vardiya,...donemler.map(dn=>kisiVardiyasi(dn,p)??null)]):p.vardiya;
  const vgun=new Map(),vardiyaGunleri=p=>{const a=vardiyaAnahtari(p);let l=vgun.get(a);if(!l){l=[];for(let d=-1;d<HDAYS;d++){const v=kisiVardiyasi(gun(d).dn,p);if(gun(d).vard.includes(v)){const w=inst(d,v);if(w)l.push([d,w]);}}
    l.ortusen=l.some(([,w],i)=>i>0&&w[0]<l[i-1][1][1]-1e-9);vgun.set(a,l);}return l;};
  const kisiPencereleri=(l,id)=>merge(l.filter(([d])=>id==null||!devam.has(id+'@'+d)).map(([,w])=>[w[0],w[1]]));
  /* Vardiyası, grupları ve ayar yetkisi aynı kişiler tek sayıyla toplanır, izinli günde izinliler düşülür: ufuk kişi başına yeniden yazılmaz. */
  const kumeler=new Map();
  for(const p of D.personel){const gs=(p.gruplar||[]).filter(g=>capG[g]);if(!gs.length&&!p.ayar)continue;
    const a=JSON.stringify([vardiyaAnahtari(p),!!p.ayar,gs]);let x=kumeler.get(a);if(!x)kumeler.set(a,x={p,ayar:!!p.ayar,gs,kisiler:[]});x.kisiler.push(p.id);}
  const kumeEkle=(x,w,c)=>{if(!c)return;if(x.gs.length){addW(capTot,w,c);for(const g of x.gs)addW(capG[g],w,c);}if(x.ayar)addW(capAyar,w,c);};
  for(const x of kumeler.values()){const l=vardiyaGunleri(x.p),n=x.kisiler.length;
    if(l.ortusen){if(x.ayar)for(const w of kisiPencereleri(l))addW(ayarTanim,w,n);for(const id of x.kisiler)for(const w of kisiPencereleri(l,id))kumeEkle(x,w,1);continue;}
    for(const [d,w] of l){if(x.ayar)addW(ayarTanim,w,n);kumeEkle(x,w,devamGunleri.has(d)?x.kisiler.filter(id=>!devam.has(id+'@'+d)).length:n);}}
  /* 3282 2a-2 (3282-7 b): operatörlü ek mesai o kişinin vardiya dışı kapasitesidir. Kişi listede yoksa, o gün devamsızsa ya da ek vardiya
     kişinin kendi vardiyasıyla (o gün ya da önceki gün başlayan) kesişiyorsa ek kapasite yoktur (sunucu taslak denetimiyle aynı kural).
     Ayar kapasitesine yalnız ayarcı operatör eklenir; operatörsüz ek mesai bugünkü gibi sanal kişidir (ayara da sayılır). */
  const kisiMap=new Map(D.personel.map(p=>[String(p.id),p]));
  const ekKisi=e=>{if(e.personel==null)return null;const p=kisiMap.get(String(e.personel));if(!p||devam.has(p.id+'@'+e.gun))return false;
    const w=inst(e.gun,e.vardiya);if(!w)return false;
    for(const d of [e.gun-1,e.gun]){if(d<-1||d>=HDAYS)continue;const v=kisiVardiyasi(gun(d).dn,p);if(!gun(d).vard.includes(v)||devam.has(p.id+'@'+d))continue;const o=inst(d,v);if(o&&o[0]<w[1]&&w[0]<o[1])return false;}
    return p;};
  for(const e of ek){const w=inst(e.gun,e.vardiya);if(!w)continue;const p=ekKisi(e);if(p===false)continue;const g=M[e.m]&&M[e.m].grup;addW(capTot,w,1);if(g)addW(capG[g],w,1);if(p===null||p.ayar){addW(capAyar,w,1);addW(ayarTanim,w,1);}}
  /* 563 c: en az bir kişinin listesinde geçen tezgâh "kayıtlı"dır; çalışırken oranı her dilimde listesinde o tezgâh olan, o dilimde çalışan
     kişilere dağıtılır (kisiDagit). Ek mesai o tezgâha operatörünü, operatör yoksa sanal bir kişi ekler. Kaydı olmayan tezgâh grup ve toplam kapasiteyle hesaplanır. */
  const PK=[],izinliler=new Set((D.devamsizlik||[]).map(x=>String(x.personel))),vav=new Map();
  const kisiDilimleri=p=>{const izinli=izinliler.has(String(p.id));let av=izinli?null:vav.get(vardiyaAnahtari(p));if(av)return av;av=new Float32Array(NS);const l=vardiyaGunleri(p);
    if(l.ortusen)for(const w of kisiPencereleri(l,p.id))addW(av,w,1);
    else for(const [d,w] of l)if(!izinli||!devam.has(p.id+'@'+d))addW(av,w,1);if(!izinli)vav.set(vardiyaAnahtari(p),av);return av;};
  for(const p of D.personel){const ms=(p.makineler||[]).filter(id=>M[id]);if(!ms.length)continue;const av=kisiDilimleri(p);
    PK.push({id:p.id,mk:new Set(ms),enCok:+p.enCok>0?+p.enCok:Infinity,av});}
  if(PK.length)for(const e of ek){if(!M[e.m])continue;const w=inst(e.gun,e.vardiya);if(!w)continue;const p=ekKisi(e);if(p===false)continue;const av=new Float32Array(NS);addW(av,w,1);PK.push({id:p?p.id:'~ek',mk:new Set([e.m]),enCok:p?1:Infinity,av,ek:1});}
  for(const id in M){if(!PK.some(p=>p.mk.has(id)&&!p.ek))continue;
    M[id].kisiler=PK.map((p,i)=>p.mk.has(id)?i:-1).filter(i=>i>=0);const kav=new Uint8Array(NS);for(const av of new Set(M[id].kisiler.map(i=>PK[i].av)))for(let k=0;k<NS;k++)if(av[k]>0)kav[k]=1;M[id].kav=kav;}
  for(const c of st.eksik||[]){const w=inst(c.gun,c.vardiya);if(!w)continue;
    if(c.grup==='ayar')addW(capAyar,w,-c.n);else{addW(capTot,w,-c.n);if(capG[c.grup])addW(capG[c.grup],w,-c.n);}}
  kisiTezgahlariniBagla(M);
  const genW=[];for(let d=-1;d<HDAYS;d++)for(const sid of gun(d).vard){const w=inst(d,sid);if(w)genW.push(w);}
  const gen=merge(genW);
  const FS=Object.fromEntries((D.fasoncular||[]).map(f=>[f.id,f]));
  FS[FASON_BELIRSIZ]=Object.assign({},FS[FASON_BELIRSIZ]||{},fasonBelirsizi(st.w));
  FS[FASON_DIS_KONTROL]=Object.assign({},FS[FASON_DIS_KONTROL]||{},disKontrolHatti(st.w));
  FS[FASON_BEKLEME]=Object.assign({},FS[FASON_BEKLEME]||{},{id:FASON_BEKLEME,ad:FASON_BEKLEME_AD,hemen:true,sureGun:0,kapasite:null,satinAlinmaz:true});
  /* 3355 a: fason adımın firması sırayla rotadan, emrin adımından, açık fason siparişinden (st.fasonFirma[iş]); fason listesinde olmayan
     firma atlanır, hiçbiri yoksa adım FASON_BELIRSIZ hattına yerleşir */
  const fasonFirmasi=(o,id)=>{if(o.fason===FASON_DIS_KONTROL)return FASON_DIS_KONTROL;const e=(st.fasonFirma||{})[id]||[];const f=[o.fason,...e].find(x=>x!=null&&x!==FASON_BELIRSIZ&&FS[x]);return f||FASON_BELIRSIZ;};
  const AP=Object.fromEntries((D.aparatlar||[]).map(a=>[a.id,a]));
  /* 3199 (A): ikincil kaynak (aparat, özel takım) personel gibi dilim dizisiyle sayılır: kapasite adettir, kesinti (bakım, kalibrasyon,
     ödünç) dokunduğu her dilimde adedi düşürür (0'a kadar, V10). Aynı kart istasyonda ve ortakta ayrı kaynaktır (IKK: kart@istasyon). */
  const IK={},IKK={};
  for(const k of D.ikincilKaynaklar||[]){const cap=new Float32Array(NS).fill(Math.max(0,+k.adet||0));
    for(const x of k.kesintiler||[]){const a=parseT(D,x.bas),b=parseT(D,x.bit);if(a==null||b==null||!(b>a))continue;
      for(let i=Math.max(0,Math.floor(a/SL+1e-9));i<Math.min(NS,Math.ceil(b/SL-1e-9));i++)cap[i]=Math.max(0,cap[i]-(+x.adet||0));}
    IK[k.id]={...k,cap};IKK[k.kart+'@'+(k.istasyon==null?'':k.istasyon)]=k.id;}
  // işlemler
  const ops=[],jobs={},bolunen={},bolme={},elenen={},otoBolunen={},bekleme={};
  /* 3681: bölünmüş adımın başlamış paylarının gerçekleşen kaydı her derlemede yeniden kurulur (bolunmusPayKur); eskisi kalmaz */
  if(st.gercek)for(const k in st.gercek)if(st.gercek[k]&&st.gercek[k].bolPay)delete st.gercek[k];
  const tezgahAdi=m=>{const t=(D.tezgahlar||[]).find(x=>String(x.id)===String(m));return String((t&&(t.kod||t.ad))||m);};
  const urun=Object.fromEntries(D.urunler.map(u=>[u.id,u]));
  /* 3512: kolun işlemediği adım (st.kolDisi) da plana girmez, ardılı onu rotadan beklemez (üst emre kancalar.js kolBagiUygula bağlar);
     biten adımdan farkı: maliyeti bu emre yazılmaz, malzemesi sahibi adımı bitirene dek ihtiyaçta kalır */
  const bitti=st.bitti||{},kolDisi=st.kolDisi||{};
  for(const [sira,j] of D.siparisler.entries()){const u=urun[j.urun];if(!u)continue;
    const due=parseT(D,j.termin),rel=parseT(D,j.serbest);
    jobs[j.id]={...j,due,rel,gelisSira:sira,ops:[]};
    for(const rotaAdimi of u.rota){const o=emirAdimi(j,rotaAdimi),id=j.id+'.'+o.k,x=(st.sapma&&st.sapma[id])||1;
      /* yeri artık olmayan kilit ve tezgâh isteği geçmez, iş ve ardılları hiç yerleşemezdi: emirde fasona alınan adımın tezgâhı, firması değişen ya
         da içeri alınan adımın eski fason hattı (dondurulan gün fason işi de kilitler). Çalışmadaki kayıt durur, adım o yere dönünce yine geçer */
      const talasHatti=o.fasonIzin&&A.fasonTalas&&FS[A.fasonTalas]?'@'+A.fasonTalas:null,fasonHatti=o.fason?'@'+fasonFirmasi(o,id):null;
      for(const t of [st.locks,st.pref]){const y=t&&t[id];if(!y)continue;const m=String(y.m||y);if(m.startsWith('@')?m!==fasonHatti&&m!==talasHatti:o!==rotaAdimi&&o.fason)delete t[id];}
      /* 3335-3b: adıma bildirilen ek süre (saat); çarpan değil, koşu süresine eklenir: hangi tezgâha yerleşirse yerleşsin aynı saat */
      const ekS=st.adimEk&&st.adimEk[id]&&isFinite(+st.adimEk[id].ekSaat)?Math.max(0,+st.adimEk[id].ekSaat):0;
      /* biten adım (st.bitti, sunucunun iş emri durumu) plana girmez; ardılı onu beklemez, malzemesi o adımda alınmıştır. 4366 a: beklemesi
         sürüyorsa (st.bekleKalan, saat) ardılı kalanı bekler: bekleme işlemi şimdiden kalan kadar sürer */
      if(bitti[id]||kolDisi[id]){const h=bitti[id]&&st.bekleKalan?+st.bekleKalan[id]:0;
        if(h>0){const bid=j.id+'.b'+o.k;bekleme[id]=bid;
          const bo={id:bid,job:j.id,k:'b'+o.k,ad:FASON_BEKLEME_AD,c:[{m:'@'+FASON_BEKLEME,fas:1,gun:h/24}],sig:0,pr:[],aile:'',aparat:null,ik:null,
            program:false,fai:false,adet:j.adet,devirAdedi:null,x:1,matYok:false,ayarsiz:true,ayarSaat:null,bekleme:h,beklemeAdimi:id,kalanBekleme:1};
          ops.push(bo);jobs[j.id].ops.push(bo);}
        continue;}
      /* adımın işleyeceği adet (24 a): önceki biten adımın hurdası düşülmüş; verilmezse sipariş adedi */
      const ad0=D.opAdet&&D.opAdet[id]!=null&&isFinite(+D.opAdet[id])?+D.opAdet[id]:j.adet;
      const nu=D.opNumune&&D.opNumune[id],so=nu&&isFinite(+nu.n)&&+nu.N>0?{n:Math.min(+nu.N,Math.max(0,+nu.n)),N:+nu.N,...(Array.isArray(nu.basamaklar)?{basamaklar:nu.basamaklar}:{})}:null,os=so==null?o:{...o,numune:so};
      /* 5185: rotada makinesi seçili adımın istasyonundaki öteki makineler (yalnizElle) motorun adayı değildir; planlamacının verdiği yer (kilit,
         istasyon sırası, elle bölme, istenen taşıma) ya da sahada başladığı makine adaydır. Kalanı op.elleAday'da durur (elle taşımanın hedefleri). */
      const butunu=o.fason?[]:(o.tezgahlar||[]).filter(t=>M[t.id]),verilen=butunu.some(t=>t.yalnizElle)?elleYerleri(st,id):null;
      const adaylar=verilen?butunu.filter(t=>!t.yalnizElle||verilen.has(String(t.id))):butunu,otoSayisi=butunu.filter(t=>!t.yalnizElle).length;
      /* 1952 (1956 a, 1958 a): rotada "paralel böl" adımı adayları arasında N paya bölünür; N = aday sayısı, adet / en küçük parça ve
         bölme sınırının (st.w.bolMaks) en küçüğü. Elle kilitli, çalışan
         ve yeri sabit adım bölünmez: yeri tek kaynaktadır. Geçici kilit (denge bölgesi, yerinde tutma) bölmeyi bozmaz: kayıtlı plandaki
         paylar kendi kilitleriyle yerinde kalır; adım tek parçaya inseydi payı plandan düşer, tam süresiyle tezgâhtaki sonraki işe ve
         ardılına taşardı (3498). Paylar ayrı işlemdir (ilk pay adımın kimliğini, ötekiler "~2", "~3" ekini taşır); hepsi
         adımın öncüllerini bekler, ardıl hepsini bekler. Adet eşit bölünür, kalan ilk paylara. */
      const kl=st.locks&&st.locks[id],sabit=(kl&&!kl.gecici)||(st.gercek&&st.gercek[id])||(st.sabitYer&&st.sabitYer[id]);
      /* 3488 c: planlamacının elle bölmesi (st.elleBol, çalışmanın elleBol'u) otomatik bölmenin yerine geçer: pay sayısı, adedi ve tezgâhı
         ondandır; rotadaki "paralel böl" ve bölme ayarı aranmaz. Fason ve yeri sabit adım bölünmez; kilit payları ayrıca kilitlenir.
         3681: başlamış adım da bölünür (çalışan kaynak 1. pay, elleBolCoz); uygulanamayan bölmenin nedeni cx.bolme'de kalır, adım sessizce
         tek parçaya dönmez. Tek paylı kayıt elle birleştirmedir (3731): adım bölünmez, rotadaki "paralel böl" de uygulanmaz; yerini motor seçer. */
      const gc=st.gercek&&st.gercek[id],gB=gc&&gc.S!=null?gc:null,kayit=st.elleBol&&st.elleBol[id],lotlu=!!(D.opLotlu&&D.opLotlu[id]);
      let eb=null;
      if(Array.isArray(kayit)&&kayit.length>=2){
        if(o.fason)bolme[id]={kod:'fason',metin:'Fason adım bölünmez'};
        else if(st.sabitYer&&st.sabitYer[id])bolme[id]={kod:'sabit',metin:'Yeri sabit adım bölünmez'};
        else if(lotlu)bolme[id]={kod:'lotlu',metin:'Kontrol lotlarına bölünmüş adım planda bölünmez'};
        else if(gc&&gc.C!=null)bolme[id]={kod:'bitti',metin:'Bitmiş adım bölünmez'};
        else{const r=/** @type {any} */(elleBolCoz(kayit,ad0,adaylar,gB,tezgahAdi));if(r&&r.neden)bolme[id]=r.neden;else if(r)eb=r.paylar;}
        /* 3681 (Risk N2): fazla sayımla kalanı 0'a inen başlamamış pay plana girmez (en az 1 adet yer tutmaz); tek pay kalırsa adım bölünmemiş gibi yerleşir */
        if(eb){const kalan=eb.filter(x=>x.basladi||x.kalan>0);if(kalan.length<eb.length){elenen[id]=eb.length-kalan.length;eb=kalan.length>=2?kalan:null;}}
      }
      const birlesik=Array.isArray(kayit)&&kayit.length===1;
      /* 3793 (istek 4): bütün payları tek kaynağa düşen otomatik bölme (st.tekPay, schedule) bölünmez: aynı tezgâhta iki pay iki ayar ve ters sıra demektir */
      const N=eb?eb.length:birlesik?1:st.w.bol&&o.bol&&!o.fason&&!sabit&&!lotlu&&!(st.tekPay&&st.tekPay[id])?Math.max(1,Math.min(otoSayisi,Math.floor(ad0/Math.max(1,+o.minParti||1)),Math.max(1,+st.w.bolMaks||1))):1;
      if(N>1)bolunen[id]=[];
      if(N>1&&!eb)otoBolunen[id]=bolunen[id];
      for(let p=0;p<N;p++){
      const pid=p===0?id:id+'~'+(p+1),ep=eb?eb[p]:null,ad=ep?(ep.basladi?ep.adet:Math.max(1,ep.kalan)):N>1?Math.floor(ad0/N)+(p<ad0%N?1:0):ad0;
      const tb=devirPartisi(o.transfer,ad,A.transferOran);
      const c=[];
      /* 4381 a: firmalı fason (çıkış günlü hat) da adımın gününü taşır: termin günü, yoksa ayarın fason günü; firmanın süresi okunmaz.
         Hemen çıkan hat (ek adımın fason beklemesi) gününü kendi taşır */
      if(o.fason){const f=fasonFirmasi(o,id),h=FS[f];c.push((f===FASON_BELIRSIZ||f===FASON_DIS_KONTROL)&&+o.fasonGun>0?{m:'@'+f,fas:1,gun:+o.fasonGun}
        :h&&!h.hemen?{m:'@'+f,fas:1,gun:+o.fasonGun>0?+o.fasonGun:FS[FASON_BELIRSIZ].sureGun}:{m:'@'+f,fas:1});
        if(st.kontrolGecen&&st.kontrolGecen[id]>0)c[0].gecen=st.kontrolGecen[id];
        if(st.fasonGidis&&st.fasonGidis[id]!=null)c[0].gidis=st.fasonGidis[id];}
      const tezgahta=t=>{const mm=M[t.id];const cyc=(+t.cevrim||0)/60*x/(1-mm.pay);
        return {m:t.id,run:sureAdedi(os,ad)*cyc/mm.verim+(p===0?ekS:0),cyc:cyc/mm.verim,su:(+t.ayar||0)/60,tbRun:sureAdedi(os,tb,true)*cyc/mm.verim,pay:mm.pay};};
      if(!o.fason)for(const t of ep?adaylar.filter(t=>t.id===ep.m):adaylar)c.push(tezgahta(t));
      const elleAday=verilen&&!ep?butunu.filter(t=>!adaylar.includes(t)).map(tezgahta):[];
      if(talasHatti)c.push({m:talasHatti,fas:1,opt:1});
      const lr=(st.ogren||{})[u.asil?u.asil+' '+o.asilK:j.urun+' '+o.k];const sig=lr&&lr.n>=3&&lr.v!=null?Math.sqrt(lr.v)/Math.max(.3,lr.f):(+st.w.mcSigma||0);
      const pr=(o.bag||[]).map(([k,t])=>[j.id+'.'+k,t==='o'&&lotKarariBekler(D,j.id+'.'+k)?'b':t]),gitti=st.fasonGidis&&st.fasonGidis[id]!=null,
        /* 5800: gönderilmiş fason önündeki bitmiş işin kalan beklemesini beklemez, parça beklemeyi geçmiştir; öteki dal bekler */
        prK=pr.filter(([p])=>(!bitti[p]&&!kolDisi[p])||(bekleme[p]&&!gitti));
      const ik=D.opKaynak&&Array.isArray(D.opKaynak[id])&&D.opKaynak[id].length?D.opKaynak[id]:null;
      const op={id:pid,job:j.id,k:o.k,ad:o.ad,c,sig,pr:prK,aile:o.aile||'',aparat:o.aparat||null,ik,
        program:o.program!==false,fai:!!o.fai,adet:ad,...(+o.cevrimde>1?{cevrimde:+o.cevrimde}:{}),...(so!=null?{numune:so}:{}),devirAdedi:+o.transfer>0?+o.transfer:null,x,matYok:prK.length<pr.length,ayarsiz:o.ayarci===false,ayarSaat:o.ayarDk!=null&&isFinite(+o.ayarDk)?Math.max(0,+o.ayarDk)/60:null,...(N===1&&gB&&gB.n>0?{sayilan:gB.n}:{}),...(elenen[id]?{elenenPay:elenen[id]}:{}),...(elleAday.length?{elleAday}:{}),...(N>1&&!eb&&p>0?{oncekiPay:p===1?id:id+'~'+p}:{}),...(N>1?{parca:p+1,parcaAdedi:N,asil:id,bolToplam:ad0,...(ep?{elle:1,bolAdet:ep.adet,kalanAdet:ep.kalan,...(ep.basladi?{sayilan:ep.sayilan}:{})}:{})}:{})};
      if(ep&&gB)bolunmusPayKur(st,gB,ep,p,id,pid,c,ad0,os);
      if(N>1)bolunen[id].push(pid);
      ops.push(op);jobs[j.id].ops.push(op);}
      if(+o.bekleme>0){const bid=j.id+'.b'+o.k;bekleme[id]=bid;
        const bo={id:bid,job:j.id,k:'b'+o.k,ad:FASON_BEKLEME_AD,c:[{m:'@'+FASON_BEKLEME,fas:1,gun:+o.bekleme/24}],sig:0,pr:[[id,'b']],aile:'',aparat:null,ik:null,
          program:false,fai:false,adet:ad0,devirAdedi:null,x:1,matYok:false,ayarsiz:true,ayarSaat:null,bekleme:+o.bekleme,beklemeAdimi:id};
        ops.push(bo);jobs[j.id].ops.push(bo);}}
  }
  /* 4366 a: beklemeli adımın ardılı adımı değil beklemesini bekler (bekleyen bağ); bekleme işlemi adımın bütün paylarını bekler (aşağıda) */
  for(const op of ops)if(!op.bekleme&&op.pr.some(([p])=>bekleme[p]))op.pr=op.pr.map(([p,t])=>bekleme[p]?[bekleme[p],'b']:[p,t]);
  /* bölünen adımı bekleyen ardıl bütün payları bekler (aynı bağ türüyle) */
  for(const op of ops)if(op.pr.some(([p])=>bolunen[p]))op.pr=op.pr.flatMap(([p,t])=>bolunen[p]?bolunen[p].map(q=>[q,t]):[[p,t]]);
  const byId=Object.fromEntries(ops.map(o=>[o.id,o]));
  /* emirler arası öncül (st.ekOncul [işlem, öncül]; sunucu girdisi, 690 b): biten ya da planda olmayan öncül beklenmez; 4375 a: beklemesi beklenir */
  for(const [a0,p0] of st.ekOncul||[])bagEkle({byId,bekleme,bolunen},a0,p0);
  for(const jid in jobs){const j=jobs[jid];let v=0;for(const o of j.ops){const m=o.c.filter(c=>!c.fas);if(m.length){const p=Math.min(...m.map(c=>c.run*(1-(c.pay||0))));v+=(o.sig*p)**2;}
      else{const f=FS[(o.c[0]||{m:'@'}).m.slice(1)];if(f&&f.sapmaGun)v+=(f.sapmaGun*24)**2;}}
    j.buf=st.w.tampon?(+st.w.tamponZ||0)*Math.sqrt(v):0;j.dueB=j.due==null?null:j.due-j.buf;}
  const succ={};for(const o of ops)for(const [p,t] of o.pr)(succ[p]=succ[p]||[]).push([o.id,t]);
  /* 3282 1c: geriye planlama. Yönü geri olan emir (emrin yönü, yoksa planınki) en geç başlamasından önce başlamaz: termin - geri tamponu -
     emrin kritik yolu. 4374 a: her adımın en geç başlaması emrin içindeki ardıllarının en geç başlamasından (ardılı yoksa termin - tampon)
     geriye kurulur; adım süresi en kısa aday süresidir (ayar + işleme). Tezgâh adımı fabrikanın çalışma saatinde geriye, tezgâhsız adım
     takvim saatiyle sayılır (işlemin kendi günü: dış kontrol, firmasız fason, 4366 bekleme; yoksa hattın süresi); emrinki en küçüğüdür.
     Bekleme ortadaysa sondaymış gibi düşülmez: ardındaki tezgâh adımı vardiya dışına kaymaz. Kapasite sayılmaz: tezgâh doluysa emir ileri kayar, gecikmesi bugünkü gibi görünür.
     En geç başlama şimdiden önceyse emir ileri planlanır, plan uyarı verir (evaluate). Başlamış ya da elle kilitli adımı olan emir
     geciktirilmez: kalan adımları yarım işi bekletir; plan bunu söyler (4363). Dondurulmuş bölgede adımı olan emir de öyledir (248 a, 2529 a):
     kayıtlı planı çözen hesabın verdiği st.donukEmir ya da bölgenin geçici kilidi (dengeKilit); kişinin yön isteği (kilitsiz satır) geçici
     kilidi düşürür. Dizmenin istenmeyen emri yerinde tuttuğu kilit (yerinde) emri sessizce oynatmaz. */
  const geriT=Math.max(0,Math.min(30,+st.w.geriTampon||0))*24;
  for(const jid in jobs){const j=jobs[jid];if(j.due==null||(j.yon==='geri'||j.yon==='ileri'?j.yon:st.w.yon)!=='geri')continue;
    const L=st.locks||{};
    if(j.ops.some(o=>(st.gercek||{})[o.id]||(L[o.id]&&!L[o.id].gecici))){j.geriAtlandi='kilit';continue;}
    if(j.ops.some(o=>L[o.id]&&L[o.id].yerinde))continue;
    if((st.donukEmir&&st.donukEmir[jid])||j.ops.some(o=>L[o.id]&&L[o.id].gecici&&!L[o.id].yerinde)){j.geriAtlandi='donuk';continue;}
    const LS={},son=j.due-geriT,ls=o=>{if(LS[o.id]!=null)return LS[o.id];LS[o.id]=son;const m=o.c.filter(c=>!c.fas);
      let lf=son;for(const [s] of succ[o.id]||[]){const q=byId[s];if(q&&q.job===jid)lf=Math.min(lf,ls(q));}
      const c0=o.c[0]||{m:'@'};
      return LS[o.id]=m.length?geriAdv(gen,lf,Math.min(...m.map(c=>c.su+c.run))):lf-donusGunu(c0,FS[c0.m.slice(1)],0)*24;};
    let enGec=Infinity;for(const o of j.ops)enGec=Math.min(enGec,ls(o));j.enGec=isFinite(enGec)?enGec:null;
    if(j.enGec!=null&&j.enGec>=st.now)j.rel=j.rel!=null?Math.max(j.rel,j.enGec):j.enGec;else j.geriSigmadi=true;}
  // malzeme
  const mat=matAlloc(st,jobs);
  // program
  const progRel=A.programSaat?adv(gen,openAt(gen,st.now),A.programSaat):st.now;
  return {st,D,A,M,days,gen,capTot,capAyar,ayarTanim,capG,PK,FS,AP,IK,IKK,ops,byId,jobs,succ,mat,progRel,bolme,otoBolunen,bekleme,bolunen,bolmesiz:new Map()};
}
/* 4375 a: emirler arası, kol ve montaj bağı tek yoldan kurulur. Öncül adımın beklemesi varsa (rotadaki ya da bitmiş adımın kalanı,
   c.bekleme: adım -> bekleme işlemi) ardıl beklemeyi bekler; bölünen adımın (c.bolunen) bütün payları bağlanır. Planda olmayan öncül
   (bitmiş, kalan beklemesi yok) beklenmez; aynı bağ ikinci kez kurulmaz. c.succ varsa (derlenmiş plan) ardıl ona da yazılır.
   @param {{byId:Record<string,any>,bekleme?:Record<string,string>,bolunen?:Record<string,string[]>,succ?:Record<string,any[]>}} c
   @param {string} a0 ardıl adım ya da işlem @param {string} p0 öncül adım ya da işlem */
function bagEkle(c,a0,p0){const B=c.bekleme||{},P=c.bolunen||{};
  const onculler=B[p0]&&c.byId[B[p0]]?[B[p0]]:P[p0]||[p0];
  for(const a of P[a0]||[a0])for(const p of onculler){const o=c.byId[a];
    if(!o||!c.byId[p]||a===p||o.pr.some(([q])=>q===p))continue;
    o.pr.push([p,'b']);if(c.succ)(c.succ[p]=c.succ[p]||[]).push([a,'b']);}}
/* 5195: satırın birim ihtiyacından işe henüz verilmemiş olan (st.matOran: "sipariş.adım|kod" -> 0-1; girdi.js tmiBitenler). Kaydı olmayan satır bütündür. */
/** @param {any} st @param {string} sid @param {any} r */
function matBirim(st,sid,r){const o=st.matOran&&r.adim!=null?st.matOran[sid+'.'+r.adim+'|'+r.kod]:null;return (+r.miktar||0)*(o==null?1:o);}
/* 5388: plandan çıkarılmış emrin dağıtıma girmeyecek adımı mı? Başlamış (payı başlamışsa bütün adım) ve firmaya gönderilmiş adım yerinde kalır. */
/** @param {any} st @param {string} job @param {string} id */
function cikarildiMi(st,job,id){if(!st.cikarilan||!Object.hasOwn(st.cikarilan,String(job)))return false;const a=id.split('~')[0];
  return !(st.cikanKalan&&st.cikanKalan[a])&&!(st.fasonGidis&&st.fasonGidis[a]!=null);}
/* Çıkan adımın malzemesi dağıtılmaz ve eksik sayılmaz: üretilmeyecek iş başka emri bekletmesin. Adımsız satır, emrin yerinde kalan adımı yoksa çıkar. */
/** @param {any} st @param {string} sid @param {any} r */
function cikanMalzeme(st,sid,r){if(!st.cikarilan||!Object.hasOwn(st.cikarilan,String(sid)))return false;
  return r.adim!=null?cikarildiMi(st,sid,sid+'.'+r.adim):!Object.keys(st.cikanKalan||{}).some(id=>id.startsWith(sid+'.'));}
/** @param {MotorDurumu} [st] @param {any} [jobs] */
function matAlloc(st,jobs){
  // etkin geliş = söz tarihi + tedarikçinin ortalama gecikmesi + giriş muayenesi (+ olay gecikmesi, risk sapması)
  // 554 a: termini beklenen satır (tb) olması gereken tarihte gelmiş sayılır, işi bekletmez; söz tarihi yalnız gösterim içindir
  const D=st.D,mats=Object.fromEntries((D.malzemeler||[]).map(m=>[m.kod,m])),ted=Object.fromEntries((D.tedarikciler||[]).map(t=>[t.id,t]));
  const sup={},po=[];for(const m of D.malzemeler||[])sup[m.kod]=[{t:-1e9,q:+m.stok||0,kalan:+m.stok||0,k:'stok'}];
  (D.satinalma||[]).forEach((p,i)=>{const soz=parseT(D,p.gelis),td=ted[p.tedarikci],m=mats[p.kod];
    const gec=(td&&+td.ortGecikmeGun||0)*24+((st.tedSapma||{})[p.tedarikci]||0)+((st.saGecik||{})[p.kod]||0),mu=(m&&+m.muayeneGun||0)*24;
    const x={t:p.tb?-1e9:soz==null?1e9:Math.max(soz+gec,soz)+mu,q:+p.miktar||0,kalan:+p.miktar||0,k:'sa',i,soz,gec,mu,tb:!!p.tb,jobs:[]};po.push(x);(sup[p.kod]=sup[p.kod]||[]).push(x);});
  for(const k in sup)sup[k].sort((a,b)=>a.t-b.t);
  const res={},summ={};
  const order=Object.values(jobs).sort((a,b)=>(a.oncelik-b.oncelik)||((a.due==null?1e9:a.due)-(b.due==null?1e9:b.due)));
  /* 1473 a: satır tükettiği adımı (adim) taşırsa malzeme o adımın başlangıcında beklenir (op: işlem -> hazır anı); biten adımın malzemesi
     tüketilmiştir, dağıtılmaz. Adımsız (eski) satır öncülsüz adımlarda beklenir. ready siparişin bütün malzemesinin hazır anıdır. */
  const bitti=st.bitti||{},kolDisi=st.kolDisi||{};
  for(const j of order){let ready=st.now;const det=[],op={};
    const kok=(j.ops||[]).filter(o=>!o.pr.length&&!o.matYok).map(o=>o.id);
    for(const r of j.malzeme||[]){const ad=r.adim!=null?j.id+'.'+r.adim:null;if(ad&&(bitti[ad]||kolDisi[ad]===2)||cikanMalzeme(st,j.id,r))continue;
      /* 5195: işe verilmiş malzeme beklenmez, başka işin malzemesini de azaltmaz; hepsi verilmişse satır yoktur. Bedel (fiyat) işin bütün malzemesinindir */
      const birim=matBirim(st,j.id,r);if(!birim&&+r.miktar)continue;
      /* 3734: bölünmüş adımın payları (pay sırasıyla) satırın malzemesini sırayla paylaşır (payHazir) */
      const paylar=ad?(j.ops||[]).filter(o=>o.id===ad||o.asil===ad).sort((a,b)=>(a.parca||1)-(b.parca||1)):[];
      const ops=ad?paylar.map(o=>o.id):kok;
      const need=birim*j.adet,s=sup[r.kod]||[];let rem=need,t=-1e9;const use=[],parti=[];
      for(const x of s){if(rem<=1e-9)break;if(x.kalan<=1e-9)continue;const q=Math.min(x.kalan,rem);x.kalan-=q;rem-=q;use.push({k:x.k,i:x.i,q});parti.push({q,t:x.t,x});t=Math.max(t,x.t);}
      const eksikQ=rem>1e-9?rem:0;const tt=eksikQ?null:Math.max(t,st.now);
      const ph=paylar.length>1?payHazir(paylar.map(o=>birim*o.adet),parti,need,st.now):null;
      parti.forEach((u,k)=>{if(u.x.k==='sa')u.x.jobs.push({j:j.id,q:u.q,kod:r.kod,ops:ph?ops.filter((_,n)=>ph.parti[n].includes(k)):ops});});
      const kaynak=eksikQ?'eksik':tt<=st.now+1e-9&&!use.some(u=>u.k==='sa'&&po[u.i].tb)?'stok':'satın alma';
      det.push({kod:r.kod,need,t:tt,kaynak,eksikQ,use,ad:mats[r.kod]?mats[r.kod].ad:r.kod,birim:mats[r.kod]?mats[r.kod].birim:'',adim:r.adim??null,ops});
      ready=tt==null?Infinity:Math.max(ready,tt);ops.forEach((id,n)=>{const h=ph?ph.hazir[n]:tt==null?Infinity:tt;op[id]=Math.max(op[id]??st.now,h);});
      const sa=(sup[r.kod]||[]).filter(x=>x.k==='sa').reduce((a,x)=>a+x.q,0);
      summ[r.kod]=summ[r.kod]||{need:0,stok:mats[r.kod]?+mats[r.kod].stok||0:0,sa};summ[r.kod].need+=need;}
    let fiyat=0;for(const r of j.malzeme||[]){const m=mats[r.kod];if(!m||m.birimFiyat==null){fiyat=null;break;}fiyat+=m.birimFiyat*r.miktar*j.adet;}
    res[j.id]={ready,det,fiyat,op};}
  return {res,summ,po};
}
/* 3734: bölünmüş adımda pay başına malzeme. Paylar (pay sırasıyla) satırın gelişlerini geliş sırasıyla alır: pay kendi adedi x miktar
   kadar, son pay kalanın tamamını (adım adedi pay toplamından farklıysa, hurda ya da sayım; bölünmemiş adım tek pay gibi bütün satırı
   bekler). Payın hazır anı kullandığı gelişlerin en geçidir; payına geliş yetmezse eksiktir (Infinity); malzemesi sıfır olan pay
   beklemez. pay: payların istediği miktar; parti: kullanılan gelişler sırasıyla ({q, t}); need: satırın toplamı.
   Dönen: hazir (pay -> an), parti (pay -> kullandığı parti sıraları). */
/** @param {number[]} pay @param {{q:number,t:number}[]} parti @param {number} need @param {number} now */
function payHazir(pay,parti,need,now){const hazir=[],kullanan=[];let bas=0;
  pay.forEach((q,n)=>{const son=n===pay.length-1,bit=son?need:Math.min(need,bas+Math.max(0,q));let t=now,top=0;const l=[];
    if(bit>bas+1e-9){t=-Infinity;let c=0;for(let k=0;k<parti.length;k++){const a=c,z=c+parti[k].q;c=z;if(z<=bas+1e-9||a>=bit-1e-9)continue;l.push(k);t=Math.max(t,parti[k].t);top=Math.min(z,bit);}
      t=top<bit-1e-9?Infinity:Math.max(t,now);}
    hazir.push(t);kullanan.push(l);bas=Math.max(bas,bit);});
  return {hazir,parti:kullanan};}
/* plandan satın almaya: gerekli tarih, hızlandır, ertele; siparişi olmayan eksik için en geç sipariş tarihi */
/** @param {any} [plan] @param {MotorDurumu} [st] */
function satinalmaListe(plan,st){const cx=plan.cx,D=st.D,mats=Object.fromEntries((D.malzemeler||[]).map(m=>[m.kod,m]));
  // plan: ilk işlemin planlanan başlangıcı; enGec: siparişi geciktirmeden en geç başlangıç (başlangıç + bolluk)
  // enGec yaklaşık: siparişin kendi bolluğu (termin − plan bitişi) kadar geç gelebilir; tezgâh sırası yok sayılır
  // 1473 a: ilk işlem malzemeyi tüketen adımdır (ids); verilmezse öncülsüz adımlar
  const first=(jid,ids)=>{const j=cx.jobs[jid];let s=Infinity,C=-Infinity;for(const o of j.ops){const r=plan.ops[o.id];if(!r)continue;C=Math.max(C,r.C);if((ids?ids.includes(o.id):!o.pr.length)&&!r.done&&!(r.S<st.now-1e-9))s=Math.min(s,r.S);}
    const fl=j.due==null||!isFinite(C)?0:Math.max(0,j.due-C);return {s,l:s+fl};};
  const ERT=10*24,out=[];
  for(const x of cx.mat.po){const p=D.satinalma[x.i];const js=x.jobs.map(u=>({...u,...first(u.j,u.ops)})).filter(u=>isFinite(u.s));
    const pl=js.length?Math.min(...js.map(u=>u.s))-x.mu:null,lt=js.length?Math.min(...js.map(u=>u.l))-x.mu:null;const dock=x.soz==null?null:x.soz+x.gec;
    let durum='bağlı iş yok';if(pl!=null&&dock!=null)durum=dock>lt+1e-9?'hızlandır':dock>pl+1e-9?'plan önce istiyor':dock<pl-ERT?'ertelenebilir':'uygun';
    out.push({tur:'sa',kod:p.kod,miktar:+p.miktar||0,tedarikci:p.tedarikci||'',soz:x.soz,etkin:dock,plan:pl,enGec:lt,fark:lt!=null&&dock!=null?(lt-dock)/24:null,durum,jobs:js.map(u=>u.j)});}
  for(const jid in cx.mat.res)for(const d of cx.mat.res[jid].det)if(d.eksikQ>0){const f=first(jid,d.ops),m=mats[d.kod]||{};const mu=(+m.muayeneGun||0)*24;const lt=isFinite(f.l)?f.l-mu:null;
    const tg=m.tedarikGun==null?null:+m.tedarikGun;out.push({tur:'eksik',kod:d.kod,miktar:d.eksikQ,plan:isFinite(f.s)?f.s-mu:null,enGec:lt,siparisEnGec:lt!=null&&tg!=null?lt-tg*24:null,durum:'sipariş yok',jobs:[jid]});}
  return out;}
/* ---- kaynak kullanımı ---- */
/** @param {Derleme} [cx] */
function newUse(cx){const u={tot:new Float32Array(NS),ayar:new Float32Array(NS),g:{},ap:{},fas:{},pl:(cx.PK||[]).map(()=>new Float32Array(NS)),pn:(cx.PK||[]).map(()=>new Uint8Array(NS)),pa:{}};for(const g in cx.capG)u.g[g]=new Float32Array(NS);for(const a in cx.AP)u.ap[a]=new Float32Array(NS);u.ik={};for(const k in cx.IK||{})u.ik[k]=new Float32Array(NS);return u;}
/* Başlamış adımın kalanı (391 a): sunucu adetten hesaplar (kalan saat, verimli; sayim son sayım anı, yoksa başlama), motor aynen kullanır.
   Gelmezse null: motor geçen süreyi düşer (elle giriş, deneme). */
/* 3335-3b: çalışan adıma bildirilen ek süre hedef bitiştir (bildirildiği andaki planlı bitiş + ek saat, tezgâhın çalışma saatiyle).
   Sunucunun kalanı adetten hesaplanır ve her sayımda yenilenir; ek süre kalana eklenseydi her sayımda yeniden sayılırdı. */
/* 5616: sayım bugünden önceyse kalan önce tezgâhın o günlerdeki çalışmasından düşer (a.gecmis: sunucunun verdiği
   [başlangıç, bitiş] saatleri, bugün 00:00'da kesilir), sonra bugünden sürer. Takvim başlangıç gününden önceyi bilmez; canlı plan da aynı aralıklardan sayar. */
function kalanPenceresi(M,a){const g=a.gecmis;if(!g||!M.rw.length)return M.rw;const b=g.bugun;return[...g.araliklar,...M.rw.filter(w=>w[1]>b).map(w=>w[0]<b?[b,w[1]]:w)];}
function kalanBitis(M,a){if(a.kalan==null||!isFinite(+a.kalan))return null;const b=adv(kalanPenceresi(M,a),a.sayim!=null&&isFinite(+a.sayim)?+a.sayim:a.S,Math.max(0,+a.kalan));
  const e=a.ek;return e&&isFinite(+e.bitis0)&&isFinite(+e.ekSaat)?Math.max(b,adv(M.rw,+e.bitis0,Math.max(0,+e.ekSaat))):b;}
/* 3488 c: elle bölmenin payları (adet, tezgâh). Geçerli: en az iki pay, her pay adımın uygun tezgâhında ve adedi pozitif tam sayı. Pay
   adetleri adımın adedine uyar (sunucu planlama-kurallar.ts elleBolmeAdetleri ile aynı kural): toplam tutarsa olduğu gibi, tutmazsa orana göre,
   her pay en az 1; adım adedi pay sayısından azsa bölme uygulanmaz.
   3681 (D): uygulanamayan bölme sessiz düşmez; {neden:{kod,metin}} döner (compile cx.bolme'ye yazar, plan kaydı ve uyarı olur). Tek kayıtlı pay
   (elle birleştirme) bölme değildir, nedensiz null.
   3681 (C): başlamış adımda (g: gerçekleşen kayıt) çalışan tezgâh 1. paydır (payı listede başka sıradaysa öne alınır); g.paylar (tezgâh -> payın
   sayılanı, sunucunun pay ilerlemesi) yoksa adımın sayılanı çalışan payındadır. Başlamış payın tezgâhı bölmede kalmalıdır. Paya düşen kalan
   adet: adet - sayılan; sayılan adedi aşan (fazla) kısım öbür payların kalanından sondan başa düşülür, adım toplamı esastır. Dönen paylar:
   {adet, m, sayilan, kalan, basladi, calisan}. Başlamamış adımda sayilan 0, kalan = adet. */
/** @param {any} l @param {number} ad0 @param {{id:string}[]} adaylar @param {any} [g] @param {(m:string)=>string} [ad] @returns {{paylar:{adet:number,m:string,sayilan:number,kalan:number,basladi:boolean,calisan:boolean}[]}|{neden:{kod:string,metin:string}}|null} */
function elleBolCoz(l,ad0,adaylar,g,ad){
  if(!Array.isArray(l)||l.length<2)return null;
  const adi=ad||String,eki=['','in','nin','ün','ün','in','nın'],ek=n=>eki[n]||'in';
  const red=(kod,metin)=>({neden:{kod,metin}});
  if(!Number.isInteger(ad0)||ad0<l.length)return red('adet',`Adet parça sayısından az (${ad0} adet, ${l.length} parça)`);
  for(let i=0;i<l.length;i++){const x=l[i];if(!x||!Number.isInteger(x.adet)||x.adet<1||typeof x.m!=='string')return red('gecersiz',`Parça ${i+1}'${ek(i+1)} adedi ya da tezgâhı geçersiz`);}
  for(let i=0;i<l.length;i++)if(!adaylar.some(t=>t.id===l[i].m))return red('tezgah',`Parça ${i+1}'${ek(i+1)} tezgâhı rotada yok`);
  const top=l.reduce((t,x)=>t+x.adet,0);let a=l.map(x=>x.adet);
  if(top!==ad0){a=l.map(x=>Math.max(1,Math.floor(ad0*x.adet/top)));let k=ad0-a.reduce((t,v)=>t+v,0);
    for(let i=0;k!==0&&i<a.length*ad0;i++){const j=i%a.length;if(k>0){a[j]++;k--;}else if(a[j]>1){a[j]--;k++;}}}
  const paylar=l.map((x,i)=>({adet:a[i],m:x.m,sayilan:0,kalan:a[i],basladi:false,calisan:false}));
  if(!g||g.S==null)return {paylar};
  /* 3801: sayım tezgâh anahtarıyla dağıtılır; aynı tezgâhta iki pay sayımı ikisine birden yazar ve plan eksik kurulur. Kaydı yazan yoldan bağımsız:
     adım başlamadan kaydedilmiş ya da eski bölme de bölünmemiş yerleşir, neden cx.bolme'de görünür (metin sunucu taslak-kurallar.ts ELLE_BOL_AYNI_TEZGAH ile aynı). */
  if(new Set(paylar.map(x=>x.m)).size<paylar.length)return red('ayni-tezgah','Başlamış adımda iki pay aynı tezgâhı seçemez (sayım iki paya yazılır, plan eksik kurulur); başka tezgâh seçin ya da payları birleştirin.');
  const j=paylar.findIndex(x=>x.m===g.m);
  if(j<0)return red('calisan',`Çalışan tezgâhın (${adi(g.m)}) payı yok`);
  if(j>0)paylar.unshift(...paylar.splice(j,1));
  const pp=g.paylar&&typeof g.paylar==='object'?g.paylar:{[g.m]:+g.n||0};
  for(const m in pp)if(+pp[m]>0&&!paylar.some(x=>x.m===m))return red('baslamis-pay',`Başlamış payın tezgâhı (${adi(m)}) bölmede yok`);
  let fazla=0;
  for(const x of paylar){x.sayilan=Math.max(0,+pp[x.m]||0);x.kalan=Math.max(0,x.adet-x.sayilan);fazla+=Math.max(0,x.sayilan-x.adet);}
  for(let i=paylar.length-1;i>=0&&fazla>0;i--){const d=Math.min(paylar[i].kalan,fazla);paylar[i].kalan-=d;fazla-=d;}
  paylar[0].calisan=true;for(const x of paylar)x.basladi=x.calisan||x.sayilan>0;
  return {paylar};}
/* 3681: bölünmüş başlamış adımın payları. Çalışan pay (1.) adımın gerçekleşen kaydını kullanır; sunucunun kalanı adımın bütün kalan adedi içindir,
   payın kalan adedine oranlanır (kalan0 ilk değerdir: derleme birden çok kez koşar, oran üst üste binmez). Sayımı olan öteki pay kendi
   gerçekleşen kaydını alır (id~n, bolPay): başlangıcı adımınki (payın kendi başlangıcı bilinmez), kalan süresi kalan adet x birim süre,
   şimdiden yürür; kalanı yoksa biten paydır, yeri sayılanla biter. */
/* 3681 (Risk S1): sunucunun adımın bütün kalanı (saat) çalışan payın kalan adedine oranlanır; derleme ile kayıtlı planın sayımla güncellenmesi
   (girdi.js calisanBirlestir) aynı oranı bu işlevden alır. */
/** @param {number|string} kalan @param {number} ad0 @param {number|string|undefined} n @param {number} payKalan */
function payKalani(kalan,ad0,n,payKalan){const R=Math.max(0,ad0-(+n||0));return R>0?+kalan*Math.min(1,payKalan/R):0;}
/** @param {any} st @param {any} g @param {any} ep @param {number} p @param {string} id @param {string} pid @param {any[]} c @param {number} ad0 */
function bolunmusPayKur(st,g,ep,p,id,pid,c,ad0,o){
  if(p===0){
    if(g.kalan0===undefined)g.kalan0=g.kalan;
    if(g.kalan0!=null&&isFinite(+g.kalan0))g.kalan=payKalani(g.kalan0,ad0,g.n,ep.kalan);
    return;}
  if(!(ep.sayilan>0))return;
  const cyc=(c.find(x=>!x.fas)||{cyc:0}).cyc;
  const sonSayim=g.sayim!=null&&isFinite(+g.sayim)?+g.sayim:st.now;
  st.gercek[pid]={m:ep.m,S:g.S,n:ep.sayilan,A:ep.adet,kalan:(o.numune?sureAdedi({cevrimde:o.cevrimde},Math.max(0,numuneAdedi(o.numune,ep.adet)-(+ep.sayilan||0))):sureAdedi(o,ep.kalan))*cyc,sayim:Math.max(g.S,st.now),bolPay:1,
    ...(ep.kalan<=0?{C:Math.max(g.S,Math.min(st.now,sonSayim)),kalan:0}:{})};}
/* Duruş satırları tezgâha göre dizinlenir. Her yerleştirme denemesi yalnız kendi tezgâhının duruşuna bakar; satırların hepsi her denemede
   taranırsa hesap süresi atölyedeki bütün tezgâhların duruş sayısıyla büyür (planlı duruş her tezgâha, her tekrarına ayrı satırdır). Dizin
   duruş listesinin kendisine bağlıdır: liste yenilenince ya da satır eklenince yeniden kurulur; satır yerinde değiştirilmez. Kimlik
   listesini aynı duruşlarla dizilen planlar paylaşır; biri yazarsa ötekiler de değişeceği için yazılamaz. */
const DURUS_DIZINI=new WeakMap(),DURUS_YOK={n:0,m:{},ids:Object.freeze([])};
/** @param {MotorDurumu} st */
function durusDizini(st){const d=st.down;if(!d||!d.length)return DURUS_YOK;let x=DURUS_DIZINI.get(d);
  if(!x||x.n!==d.length){x={n:d.length,m:{},ids:Object.freeze(d.map(y=>y.id))};for(const y of d)(x.m[y.m]=x.m[y.m]||[]).push(y);DURUS_DIZINI.set(d,x);}
  return x;}
/** @param {MotorDurumu} st @param {string} m */
const tezgahDuruslari=(st,m)=>durusDizini(st).m[m]||[];
/* Kilitli iş (kilit a): saati şimdiden ileriyse tezgâhında tam kilit saatinde sabittir; öncülünü beklemez (dondurulmuş gibi), öteki işler
   etrafına dizilir. Saatte arıza ya da bakım varsa iş arıza süresince durur, uyarı çıkar. Saati geçmiş kilit yalnız tezgâhı bağlar. */
/** @param {any} [o] @param {any} [lk] @param {Derleme} [cx] */
function kilitYeri(o,lk,cx){if(!lk||lk.S==null||!isFinite(+lk.S)||+lk.S<cx.st.now-1e-9)return null;const c=o.c.find(x=>x.m===lk.m&&!x.fas),M=c&&cx.M[c.m];if(!M)return null;
  /* 3601: kilit saati kaynağın çalışmadığı bir ana (vardiya dışı, mola, kapalı gün) düşerse iş ilk açık ana yerleşir; sunucu sabit işi kaynağın takvimi dışında kabul etmez (servis sabitYeri). Kilit kaydı değişmez, plandaki yer değişir. */
  const su=c.su+(o.fai?c.cyc+(+cx.A.faiSaat||0):0),run=o.fai?Math.max(0,c.run-c.cyc):c.run;const S=openAt(su>0?M.sw:M.rw,+lk.S);if(!isFinite(S))return null;if(S>+lk.S+1e-9)(cx.kilitKaymalari=cx.kilitKaymalari||new Map()).set(o.id,{eski:+lk.S,yeni:S});const Su=adv(M.sw,S,su),C=adv(M.rw,Su,run);if(!isFinite(C))return null;
  const downHit=tezgahDuruslari(cx.st,c.m).some(d=>d.from<C-1e-9&&d.to>S+1e-9);
  return {id:o.id,job:o.job,m:c.m,S,Su,C,lot1:adv(M.rw,Su,Math.min(run,ilkRun(o,c,cx))),su,run,pin:1,kilit:1,why:{t:'kilit'},downHit,pay:c.pay||0};}
/* Kilitli iş tezgâhın boş anını ilerletmez: önüne sığan iş kilitten önce yapılır, sığmayan kilitten sonra başlar (tMach). */
/* 4840 a: kişinin her insanlı istasyonda ayrı el tezgâhı vardır (4300) ama kişi aynı anda tek işi yapar. Personel ve yetkinlik kısıtı açıkken
   bunu kisiDagit sağlar ve plan ona bırakılır; biri kapalıyken kişinin kendi işleri burada sıraya girer, çünkü canlı plan da kişinin
   işlerini tek kuyrukta dizer. Makinelerin operatör oranına dokunulmaz.
   Aralık dakikasıyla tutulur: dilime yuvarlanırsa kısa işlerin arası açılır. Tek el tezgâhlı kişide tezgâhın kendi sırası yeter. */
const EL_TEZGAHI=/^kisi-(\d+)(?:-\d+)?$/;
/** @param {Record<string,any>} M */
function kisiTezgahlariniBagla(M){/** @type {Record<string,string[]>} */const l={};
  for(const id in M){const x=EL_TEZGAHI.exec(id);if(x)(l[x[1]]=l[x[1]]||[]).push(id);}
  for(const k in l)if(l[k].length>1&&!l[k].every(id=>M[id].opOran>0&&M[id].kisiler))for(const id of l[k]){M[id].kisi=k;M[id].kisiTezgahlari=l[k];}}
/* Aynı anda tek iş alan kaynak: tezgâh ya da birden çok el tezgâhı olan kişi. */
/** @param {Derleme} cx @param {string} m @returns {string} */
const tekIsKaynagi=(cx,m)=>cx.M[m]&&cx.M[m].kisi!==undefined?`kisi-${cx.M[m].kisi}`:m;
/* Tezgâhta yer değişti: hızlı deneme önbelleği (evalOp) o tezgâhta, el tezgâhıysa kişinin öteki tezgâhlarında da geçersizdir. */
/** @param {Derleme} cx @param {any} ctx @param {string} m */
function yerDegisti(cx,ctx,m){for(const x of (cx.M[m]&&cx.M[m].kisiTezgahlari)||[m])ctx.ver[x]=(ctx.ver[x]||0)+1;}
/** @param {Derleme} cx @param {any} ctx @param {any} r @param {boolean} [birak] */
function kisiIsi(cx,ctx,r,birak){const k=cx.M[r.m]&&cx.M[r.m].kisi;if(k===undefined)return;const l=ctx.kisi[k]=ctx.kisi[k]||[];
  if(!birak){l.push([r.S,r.C,r.id]);return;}
  const i=l.findIndex((/** @type {any[]} */x)=>x[2]===r.id);if(i>=0)l.splice(i,1);}
/** @param {Derleme} [cx] @param {any} [ctx] @param {any} [r] */
function kilitKoy(cx,ctx,r){ctx.P[r.id]=r;(ctx.kilit[r.m]=ctx.kilit[r.m]||[]).push([r.S,r.C,r.id]);kisiIsi(cx,ctx,r);addUse(cx,ctx.u,cx.M[r.m],r,cx.byId[r.id].aparat);}
/** Öncülün ardılını serbest bıraktığı an. @param {any} q @param {string} t */
const onculAni=(q,t)=>t==='o'&&!q.fas?q.lot1:q.C;
/* 5299: tut'taki iş, öteki işler dizilmeden görülen yerine konur ve kilit gibi yer tutar. Yer yalnız bugün de geçerliyse verilir: olağan
   dizmenin alt sınırı (öncül, malzeme, bekleme, serbest bırakma; predBound) geçilmiş, tezgâhı, kişisi, ayarcısı ve ikincil kaynağı boşta.
   Tezgâh o saatte kapalıysa açıldığı an denenir. Geçersizse iş olağan sırasına kalır. Görülen saat dakikaya yuvarlıdır: beklenen an
   dakikanın içindeyse başlangıç odur. */
/** @param {Derleme} cx @param {any} ctx @param {Record<string,{m:string,S:number,why?:any}>} tut */
function gorulenYereKoy(cx,ctx,tut){
  const DAKIKA=1/60+1e-6,ids=Object.keys(tut).filter(id=>cx.byId[id]).sort((a,b)=>tut[a].S-tut[b].S||(a<b?-1:1));
  for(let deg=true;deg;){deg=false;
    for(const id of ids){if(ctx.P[id])continue;
      const o=cx.byId[id],{m,S,why}=tut[id],b=predBound(o,cx,ctx);if(!b)continue;
      const komsu=Object.values(ctx.P).filter((/** @type {any} */q)=>!q.fas&&tekIsKaynagi(cx,q.m)===tekIsKaynagi(cx,m));
      let bas=S;for(const e of [b.s,...komsu.filter(q=>q.S<S).map(q=>q.C)])if(e>bas&&e<=S+DAKIKA)bas=e;
      const r=kilitYeri(o,{m,S:bas},cx);if(cx.kilitKaymalari&&!(cx.st.locks||{})[id])cx.kilitKaymalari.delete(id);
      if(!r||b.s>r.S+1e-6||b.fin>r.C+DAKIKA)continue;
      if(komsu.some(q=>q.S<r.C-1e-6&&q.C>r.S+1e-6)||checkUse(cx,ctx.u,cx.M[m],r,o.aparat,o))continue;
      delete r.pin;delete r.kilit;r.why=why||null;
      kilitKoy(cx,ctx,r);deg=true;}}
}
function k0(t){return Math.max(0,Math.floor(t/SL+1e-9));}
function k1(t){return Math.min(NS,Math.ceil(t/SL-1e-9));}
/* Kayıtlı tezgâhın oranı dilimde açgözlü dağıtılır: en az yüklü kişi önce; kişinin oran toplamı 1'i, tezgâh sayısı enCok'u geçmez.
   Sığmazsa null. Aynı kullanımda aynı sonucu verir: checkUse ile addUse aynı dağıtımı bulur. */
/** @param {Derleme} [cx] @param {any} [u] @param {any} [M] @param {any} [k] */
function kisiDagit(cx,u,M,k){let kalan=M.opOran;const sec=[];
  const ad=M.kisiler.filter(i=>{const p=cx.PK[i];return p.av[k]>0&&u.pl[i][k]<1-1e-6&&u.pn[i][k]<p.enCok;}).sort((a,b)=>u.pl[a][k]-u.pl[b][k]||a-b);
  for(const i of ad){const al=Math.min(kalan,1-u.pl[i][k]);sec.push([i,al]);kalan-=al;if(kalan<=1e-6)return sec;}
  return null;}
/* 1310 a: ayarcı yalnız rotada ayarı işaretli adımın hazırlığında aranır; ayarsız adımın hazırlık süresi sayılır, ayarcı kullanmaz */
/** @param {Derleme} [cx] @param {any} [r] */
function ayarciIster(cx,r){const o=cx.byId[r.id];return r.su>0&&!(o&&o.ayarsiz)&&!(o&&o.ayarSaat===0);}
/* 4301: tezgâhın hazırlık yapılabilen hiçbir diliminde (takvimin tamamında) ayarcının vardiya tanımı yoksa ayarlı iş o tezgâha hiç yerleşmez:
   takvim boyunca aranmaz, takvim büyütülmez (aynı hafta düzeni tekrar eder). İzinle boşalan dilim ayarcısız sayılmaz (ayarTanim).
   Derleme başına tezgâh başına bir kez bulunur. */
/** @param {Derleme} [cx] @param {any} [M] */
function ayarciAcik(cx,M){if(M.ayarciAcik===undefined){let v=false;for(let k=0;k<NS;k++)if(M.smask[k]&&cx.ayarTanim[k]){v=true;break;}M.ayarciAcik=v;}return M.ayarciAcik;}
/* 2513 a (1310 a): ayarcı hazırlık penceresinin yalnız ayar süresi kadar baştaki kısmında meşguldür; ayar dakikası rotada yoksa (null) bütün
   hazırlık ayarcıdadır (eski kayıt). Hazırlık tezgâhı yine tutar. */
/** @param {Derleme} [cx] @param {any} [M] @param {any} [r] */
function ayarciBitis(cx,M,r){const o=cx.byId[r.id];if(!o||o.ayarSaat==null||o.ayarSaat>=r.su-1e-9)return r.Su;return Math.min(r.Su,adv(M.sw,r.S,o.ayarSaat));}
/* 3199 (A): adımın ikincil kaynak isteği tezgâhın istasyonundaki satıra, yoksa ortak satıra düşer; tanımsız kart sayılmaz (kisitlar.js
   uyarır). Dönen: [kaynak, adet, yalnız işleme mi]. Tezgâh başına bir kez çözülür (aynı derlemede aynı sonuç). */
/** @param {Derleme} [cx] @param {any} [o] @param {any} [M] */
function ikSec(cx,o,M){if(!o||!o.ik||!cx.IKK)return null;const c=o.ikc||(o.ikc={});if(c[M.id]!==undefined)return c[M.id];
  const l=[];for(const x of o.ik){const id=cx.IKK[x.kart+'@'+M.grup]||cx.IKK[x.kart+'@'];if(id&&!l.some(y=>y[0]===id))l.push([id,Math.max(1,+x.adet||1),x.asama==='isleme']);}
  return c[M.id]=l.length?l:null;}
/* Sert kaynak tezgâhla birlikte boş olmalı: "ayar ve işleme" isteği S..C, "yalnız işleme" Su..C boyunca her dilimde adet kadar. İzle kaynak
   sınırlamaz, kullanımı yine yazılır (evaluate aşımı uyarır). */
/** @param {Derleme} [cx] @param {any} [u] @param {any} [M] @param {any} [r] @param {any} [o] */
function ikCheck(cx,u,M,r,o){const l=ikSec(cx,o,M);if(!l)return null;
  for(const [id,n,isl] of l){const K=cx.IK[id];if(K.kisit!=='sert')continue;const U=u.ik[id];
    for(let k=k0(isl?r.Su:r.S),son=k1(r.C);k<son;k++)if(U[k]+n>K.cap[k]+1e-6)return {k,t:'ikincil',r:id,n,kalici:K.cap[k]<n-1e-6,off:isl?r.Su-r.S:0};}
  return null;}
/** @param {Derleme} [cx] @param {any} [u] @param {any} [M] @param {any} [r] @param {any} [sign] */
function ikAdd(cx,u,M,r,sign){const l=ikSec(cx,cx.byId[r.id],M);if(!l)return;
  for(const [id,n,isl] of l){const U=u.ik[id];for(let k=k0(isl?r.Su:r.S),son=k1(r.C);k<son;k++)U[k]+=n*sign;}}
/* 3199 (D): özel takımın ömrü plan sırasında taşınır (ctx.omur, kaynak başına kalan; başlangıç CNC Kurulum'daki kalan payı, yoksa tam ömür,
   V13). İşleme ömrü dakika (verim ve pay düşülmüş işleme süresi) ya da adet olarak tüketir. Kalan yetmezse ömrün bittiği anda değişim
   süresi kadar duruş eklenir ve takım yenilenir (V14: değişim iş içinde, ömür bittiği an); iş bu yüzden yer değiştirmez, yalnız uzar. */
/** @param {Derleme} [cx] @param {any} [ctx] @param {any} [o] @param {any} [M] @param {any} [c] @param {any} [run] */
function takimIhtiyaci(cx,ctx,o,M,c,run){const l=ikSec(cx,o,M);if(!l)return null;let ek=0;const tk=[];
  for(const [id] of l){const K=cx.IK[id];if(K.tur!=='ozel_takim'||!(+K.omur>0)||!K.omurBirimi)continue;
    const omur=+K.omur,kalan=ctx.omur&&ctx.omur[id]!=null?ctx.omur[id]:omur*(K.kalanPay==null?1:K.kalanPay);
    const ihtiyac=K.omurBirimi==='adet'?(+o.adet||0):run*(1-(c.pay||0))*60;
    const n=ihtiyac>kalan+1e-9?Math.ceil((ihtiyac-kalan)/omur-1e-9):0;const dk=n*Math.max(0,+K.degisimDk||0);
    ek+=dk/60;tk.push({id,kalan,ihtiyac,n,dk,sonra:kalan+n*omur-ihtiyac,bilinmiyor:K.kalanPay==null});}
  return tk.length?{ek,tk}:null;}
/** @param {Derleme} [cx] @param {any} [u] @param {any} [M] @param {any} [r] @param {any} [apId] @param {any} [o] */
function checkUse(cx,u,M,r,apId,o){
  // dönüş: -1 uygun; yoksa sorunlu slot ve tür
  if(ayarciIster(cx,r)){const z=ayarciBitis(cx,M,r);for(let k=k0(r.S),son=k1(z);k<son;k++)if(M.smask[k]&&u.ayar[k]+1>cx.capAyar[k]+1e-6)return {k,t:'ayarci',kalici:cx.capAyar[k]<1};}
  const d=M.opOran;
  if(d>0&&M.kisiler){
    for(let k=k0(r.Su),son=k1(r.C);k<son;k++){if(!M.rmask[k])continue;if(M.isiksiz&&!M.smask[k])continue;
      if(!kisiDagit(cx,u,M,k))return {k,t:'yetkin',kalici:!M.kav[k],kisi:1};}}
  else if(d>0){const G=u.g[M.grup],cG=cx.capG[M.grup];
    for(let k=k0(r.Su),son=k1(r.C);k<son;k++){if(!M.rmask[k])continue;if(M.isiksiz&&!M.smask[k])continue;
      if(u.tot[k]+d>cx.capTot[k]+1e-6)return {k,t:'personel',kalici:cx.capTot[k]<d};
      if(G&&G[k]+d>cG[k]+1e-6)return {k,t:'yetkin',kalici:cG[k]<d};}}
  if(apId&&u.ap[apId]){const cap=+cx.AP[apId].adet||1;for(let k=k0(r.S),son=k1(r.C);k<son;k++)if(u.ap[apId][k]+1>cap+1e-6)return {k,t:'aparat',kalici:false};}
  return ikCheck(cx,u,M,r,o);
}
/** @param {Derleme} [cx] @param {any} [u] @param {any} [M] @param {any} [r] @param {any} [apId] @param {any} [sign] */
function addUse(cx,u,M,r,apId,sign=1){
  if(ayarciIster(cx,r)){const z=ayarciBitis(cx,M,r);for(let k=k0(r.S),son=k1(z);k<son;k++)if(M.smask[k])u.ayar[k]+=sign;}
  const d=M.opOran;if(d>0){const G=u.g[M.grup];const pa=M.kisiler&&sign>0?(u.pa[r.id]=[]):null;
    for(let k=k0(r.Su),son=k1(r.C);k<son;k++){if(!M.rmask[k])continue;if(M.isiksiz&&!M.smask[k])continue;u.tot[k]+=d*sign;if(G)G[k]+=d*sign;
      if(pa){const sec=kisiDagit(cx,u,M,k);if(sec)for(const [i,al] of sec){u.pl[i][k]+=al;u.pn[i][k]++;pa.push(k,i,al);}}}
    if(M.kisiler&&sign<0&&u.pa[r.id]){const a=u.pa[r.id];for(let j=0;j<a.length;j+=3){u.pl[a[j+1]][a[j]]-=a[j+2];u.pn[a[j+1]][a[j]]--;}delete u.pa[r.id];}}
  if(apId&&u.ap[apId])for(let k=k0(r.S),son=k1(r.C);k<son;k++)u.ap[apId][k]+=sign;
  if(u.ik)ikAdd(cx,u,M,r,sign);
}

/* 3335-3c: adıma bildirilen bekleme (malzeme yok, kişi yok): işlem bu andan önce başlayamaz (st.adimBekle: işlem -> { kadar }). */
/** @param {any} st @param {string} id @returns {number} */
function beklemeAni(st,id){const b=st.adimBekle&&st.adimBekle[id],k=b?+b.kadar:NaN;return isFinite(k)?k:-Infinity;}
/* ---- tek işlem zamanlaması ---- */
/* ctx.eksikli: yerleşmemiş öncül sınır koymaz (zincir geriye doğru yerleşirken öncül henüz yoktur). İşaret ctx'te durur, çünkü kancalar bu
   işlevi sarar ve fazladan değişkeni aktarmaz. */
/** @param {any} [o] @param {Derleme} [cx] @param {any} [ctx] */
function predBound(o,cx,ctx){
  const st=cx.st,A=cx.A,P=ctx.P,j=cx.jobs[o.job];
  let s=st.now,why={t:'simdi'},fin=-Infinity,finRef=null;
  if(j.rel!=null&&j.rel>s){s=j.rel;why={t:'serbest'};}
  {const bk=beklemeAni(st,o.id);if(bk>s){s=bk;why={t:'bekleme'};}}
  {const mr=cx.mat.res[o.job],mt=mr&&mr.op?mr.op[o.id]:undefined;if(st.w.mat==='sert'&&mt!=null&&mt>s){s=mt;why={t:'malzeme'};}}
  if(!o.program&&cx.progRel>s){s=cx.progRel;why={t:'program'};}
  const tas=+A.tasimaSaat||0;
  for(const [pid,ty] of o.pr){const p=P[pid];if(!p){if(ctx.eksikli)continue;return null;}
    if(ty==='o'&&!p.fas){const t=p.lot1+tas;if(t>s){s=t;why={t:'rota',r:pid,o:1};}if(p.C+tas>fin){fin=p.C+tas;finRef=pid;}}
    else{const t=p.C+(p.fas?0:tas);if(t>s){s=t;why={t:'rota',r:pid};}}}
  /* 3793 (istek 4): otomatik bölmenin payları pay numarası sırasıyla başlar */
  if(o.oncekiPay){const q=P[o.oncekiPay];if(q&&q.S>s){s=q.S;why={t:'pay-sirasi',r:o.oncekiPay};}}
  const lk=st.locks[o.id];if(lk&&lk.S>s){s=lk.S;why={t:'kilit'};}
  return {s,why,fin,finRef};
}
/** @param {any} [o] @param {any} [c] @param {Derleme} [cx] @param {any} [ctx] @param {any} [b] */
function tFason(o,c,cx,ctx,b){
  const f=cx.FS[c.m.slice(1)];if(!f)return null;let r=b.s,why=b.why;
  /* gönderilmiş fason yeni çıkış ve boş yer beklemez; dönene kadar firmada yer tutar */
  if(c.gidis!=null){const ret=gidistenDonus(r,donusGunu(c,f,FASON_VARSAYILAN_GUN)*24,c,cx.st.now);return {id:o.id,job:o.job,m:c.m,fas:1,S:r,Su:r,C:ret,lot1:ret,su:0,run:ret-r,cost:f.fiyat!=null?f.fiyat*o.adet:null,why,...(f.id===FASON_BELIRSIZ?{gk:+c.gun>0?'rota':'ayar'}:{})};}
  /* hemen çıkan hat (firmasız, dış kontrol, bekleme): öncülün bitişinde çıkar, süresi kadar sonra döner */
  if(f.hemen){const ret=r+donusGunu(c,f,0)*24;const y={id:o.id,job:o.job,m:c.m,fas:1,S:r,Su:r,C:ret,lot1:ret,su:0,run:ret-r,cost:null,why};
    /* firmasız adımın süresi nereden geldi: notlar kullanıcıyı değiştirebileceği yere yönlendirir (kancalar.js sipariş ve elle termini yazar) */
    if(f.id===FASON_BELIRSIZ)y.gk=+c.gun>0?'rota':'ayar';return y;}
  const lots=ctx.fas[f.id]||[];
  for(let d=Math.floor(r/24);d<HDAYS;d++){const dy=cx.days[d];if(dy.tatil||!(f.cikisGunleri||[]).includes(dy.wd))continue;
    const ex=d*24+(f.cikisSaat==null?16:+f.cikisSaat);if(ex<r-1e-9)continue;
    const ret=ex+donusGunu(c,f,FASON_VARSAYILAN_GUN)*24;const n=lots.filter(l=>l[0]<ret&&l[1]>ex).length;
    /* B-2483-16: firmanın kapasitesi bilinmiyorsa (null) aynı anda iş sınırı konmaz; sayı uydurulmaz */
    const kap=f.kapasite==null||f.kapasite===''||!isFinite(+f.kapasite)?null:+f.kapasite;
    if(kap!=null&&n>=kap){why={t:'fason-kap'};continue;}
    if(ex>r+1e-9&&why.t!=='fason-kap')why={t:'fason-cikis',r:f.id};
    const minH=Math.min(...o.c.filter(x=>!x.fas).map(x=>x.run),Infinity);
    const cost=c.opt?(isFinite(minH)&&f.saatFiyat!=null?minH*f.saatFiyat:null):(f.fiyat!=null?f.fiyat*o.adet:null);
    return {id:o.id,job:o.job,m:c.m,fas:1,S:ex,Su:ex,C:ret,lot1:ret,su:0,run:ret-ex,cost,why};}
  return null;
}
/* 2785 b: hazırlığın başlayabileceği yer: s, hazırlık o blokta bitiyorsa; yoksa sığdığı ilk bloğun başı; sığan blok yoksa null. */
/** @param {any} M @param {number} s @param {number} Su @param {number} su @returns {number|null} */
function hazirlikBasi(M,s,Su,su){const bi=M.sblok.findIndex((/** @type {number[]} */[a,z])=>s>=a-1e-9&&s<z-1e-9);
  if(bi>=0&&Su<=M.sblok[bi][1]+1e-9)return s;
  const nx=M.sblok.findIndex((/** @type {number[]} */[a,z],/** @type {number} */i)=>i>bi&&a>s+1e-9&&workIn(M.sw,a,z)>=su-1e-9);return nx<0?null:M.sblok[nx][0];}
/** @param {any} [o] @param {any} [c] @param {Derleme} [cx] @param {any} [ctx] @param {any} [b] @param {any} [fast] */
function tMach(o,c,cx,ctx,b,fast){
  const st=cx.st,w=st.w,M=cx.M[c.m];if(!M)return null;
  let s=b.s,why=b.why;
  if(ctx.av[c.m]>s){s=ctx.av[c.m];why={t:'tezgah',r:ctx.lastId[c.m]};}
  const lf=ctx.lastFam[c.m];
  const famHit=!!o.aile&&lf===o.aile;
  let su=c.su;
  const mx=cx.D.ayarMatrisi;
  if(lf!=null&&o.aile&&mx){const e=mx.find(x=>x.den===lf&&x.ye===o.aile);if(e)su=(+e.dk)/60;else if(famHit)su=c.su*w.famK;}
  else if(famHit)su=c.su*w.famK;
  /* sunucu (A4 3b): önüne iş konan çalışan iş kaldığı yerden sürer, ayarı yapılmıştır */
  if(st.ayarsiz&&st.ayarsiz[o.id])su=0;
  if(o.fai)su+=c.cyc+(+cx.A.faiSaat||0);
  const run=o.fai?Math.max(0,c.run-c.cyc):c.run;
  const lastLot=Math.min(run,c.tbRun);
  if(ayarciIster(cx,{id:o.id,su})&&!ayarciAcik(cx,M)){((ctx.ayarciRet||(ctx.ayarciRet={}))[o.id]=ctx.ayarciRet[o.id]||new Set()).add(c.m);return null;}
  const tki=takimIhtiyaci(cx,ctx,o,M,c,run),tkEk=tki?tki.ek:0;
  const W0=su>0?M.sw:M.rw;const s_in=s;let ikBas=null;
  /* 5188: deneme sınırı yalnız ilerlemeyen aramayı keser; bir dilim ya da daha çok ilerleyen deneme sınırdan düşmez. Kişi, aparat ya da ayarcı
     haftalarca doluysa iş boşaldığı ana kadar aranır. Kısıtlar takvimin dilimlerinde ölçülür: takvimden sonra başlayan iş ölçülemez, yerleşmez
     (gece yarısını aşan son vardiya takvimin birkaç saat ötesine uzanır). */
  for(let it=0;it<600+(s-s_in)/SL;it++){
    s=openAt(W0,s);if(!isFinite(s)||s>=NS*SL-1e-9)return null;
    const Su=adv(M.sw,s,su);if(!isFinite(Su))return null;
    /* 2785 b: hazırlık başladığı blokta biter; sığmazsa hazırlığın sığdığı ilk blokta başlar, sığan blok yoksa iş yerleşmez. İşleme
       vardiya sınırında bölünür; tezgâh S..C boyunca bu işindir (ctx.av), bekleme aralığına başka işin hazırlığı girmez. */
    if(su>0){const hs=hazirlikBasi(M,s,Su,su);if(hs===null)return null;if(hs!==s){s=hs;continue;}}
    const C=adv(M.rw,Su,run+tkEk);if(!isFinite(C))return null;
    const H0=UFUK*24,ufukDisi=C>H0+1e-9?workIn(M.rw,Math.max(Su,H0),C)+(Su>H0?workIn(M.sw,Math.max(s,H0),Su):0):0;
    if(b.fin>-Infinity&&C<b.fin+lastLot-1e-9){const need=b.fin+lastLot-C;s+=Math.max(need,SL);why={t:'rota',r:b.finRef,o:2};continue;}
    const kl=ctx.kilit&&ctx.kilit[c.m]&&ctx.kilit[c.m].find(([a,z])=>s<z-1e-9&&C>a+1e-9);if(kl){s=kl[1];why={t:'tezgah',r:kl[2]};continue;}
    const ki=M.kisi!==undefined&&ctx.kisi[M.kisi]&&ctx.kisi[M.kisi].find(([a,z])=>s<z-1e-9&&C>a+1e-9);if(ki){s=ki[1];why={t:'kisi',r:ki[2]};continue;}
    /* 1310 a, 2513 a: kimlik ayarcı denetimi içindir (ayarciIster ayarsız adımı, ayarciBitis ayar süresini adımdan okur) */
    const r={id:o.id,S:s,Su,C,su};
    const bad=fast?null:checkUse(cx,ctx.u,M,r,o.aparat,o);
    if(bad){let k=bad.k+1;
      if(bad.t==='ikincil'){if(ikBas===null)ikBas=s;if(bad.kalici){const K=cx.IK[bad.r];while(k<NS&&K.cap[k]<bad.n-1e-6)k++;}s=Math.max(s+1e-6,k*SL-bad.off);why={t:'ikincil',r:bad.r};continue;}
      if(bad.kalici&&bad.kisi){while(k<NS&&!M.kav[k])k++;}
      else if(bad.kalici){const cap=bad.t==='ayarci'?cx.capAyar:bad.t==='personel'?cx.capTot:cx.capG[M.grup];const need=bad.t==='ayarci'?1:M.opOran;while(k<NS&&cap[k]<need-1e-6)k++;}
      s=Math.max(s+1e-6,k*SL);why={t:bad.t};continue;}
    const lot1=Math.min(C,adv(M.rw,Su,Math.min(run,ilkRun(o,c,cx))));
    const cost=M.ucret==null?null:(run*(1-M.pay)*M.ucret+su*(M.ucret+(+cx.A.ayarciUcret||0)));
    const dl=tezgahDuruslari(st,c.m);
    const downHit=dl.some(d=>d.from<C-1e-9&&d.to>s+1e-9)||dl.some(d=>d.from<=s_in+1e-9&&d.to>=s-1e-9&&s>s_in+1e-9);
    if(s>s_in+1e-9&&dl.some(d=>d.from<=s_in+1e-9&&d.to>=s-1e-9))why={t:'ariza',r:c.m};
    /* 2509 a: pay, işleme süresini uzatan pay oranıdır (acil iş payı ve arıza payı); canlı plan saati uzatılmış süredir, sapma ve öğrenme
       ölçümü işleme süresini (run) (1-pay) ile çarparak uzatılmamış süreye döner */
    const res={id:o.id,job:o.job,m:c.m,S:s,Su,C,lot1,su,run,cost,why,famHit,downHit,pay:c.pay||0};
    if(ufukDisi>1e-9)res.ufukDisi=ufukDisi;
    /* Çizelgedeki bekleme taraması ve "Oynat": iş ikincil kaynak yüzünden kaydıysa ilk aday başlangıç (kaymadan önceki yer).
       Bir dakikadan kısa kayma dilim yuvarlamasıdır, bekleme sayılmaz. */
    if(ikBas!==null&&why&&why.t==='ikincil'&&s-ikBas>=1/60-1e-9)res.ikBas=ikBas;
    if(tki)res.takim=tki.tk.map(t=>({id:t.id,dk:t.dk,n:t.n,kalan:t.kalan,ihtiyac:t.ihtiyac,sonra:t.sonra,bilinmiyor:t.bilinmiyor,
      at:t.n>0?adv(M.rw,Su,run*Math.min(1,Math.max(0,t.kalan/Math.max(t.ihtiyac,1e-9)))):null}));
    return res;
  }
  return null;
}
/** @param {any} [o] @param {any} [c] @param {Derleme} [cx] @param {any} [ctx] @param {any} [fast] */
function timing(o,c,cx,ctx,fast){const b=predBound(o,cx,ctx);if(!b)return null;return c.fas?tFason(o,c,cx,ctx,b):ctx.dizi&&ctx.dizi[c.m]?tDizi(o,c,cx,ctx,b,fast):tMach(o,c,cx,ctx,b,fast);}
/* 4824 (karar a): elle sıradaki işi olan tezgâhta yerleşmiş iş yerinden oynamaz; sonraki iş ondan önceki boşluğa yalnız sığıyorsa girer,
   yoksa arkasına geçer. ctx.dizi: tezgâhın sabit ve donuk işlerden sonraki işleri, zaman sırasıyla. Kişi, aparat ve ayarcı yerleşmiş işlerin
   kullanımından düşülür; araya giren iş ardındakinin hazırlığını uzatıyorsa (ürün ailesi, bölünmüş parti) da girmez. Elle sırada olmayan
   iş yalnız sıradaki işin önündeki boşluğa girer, ötekiler arasında bugünkü gibi sona dizilir. */
/** @param {any} o @param {any} c @param {Derleme} cx @param {any} ctx @param {any} b @param {any} [fast] */
function tDizi(o,c,cx,ctx,b,fast){
  const m=c.m,M=cx.M[m];if(!M)return null;
  const l=ctx.dizi[m],av=ctx.av[m]==null?-Infinity:ctx.av[m];
  let son=l.length-1;if(!ctx.sirali.has(o.id))while(son>=0&&!ctx.sirali.has(l[son].id))son--;
  /* Boşluk denenmeden süreyle elenir: işin en kısa hazırlığı ve işlemesi vardiya takvimiyle sığmıyorsa bakılmaz. Aile, bölünmüş parti ve
     yapılmış ayar hazırlığı kısaltabilir; onlarda hazırlık 0 sayılır. */
  const suEn=o.aile||o.job.includes('/')||(cx.st.ayarsiz&&cx.st.ayarsiz[o.id])?0:c.su;
  for(let i=0;i<=l.length;i++){
    if(i>son&&i<l.length)i=l.length;
    const on=i?l[i-1]:null,ard=l[i],bos=Math.max(b.s,av,on?on.C:-Infinity);
    if(ard&&(ard.S-bos<c.run-1e-6||adv(M.rw,suEn>0?adv(M.sw,bos,suEn):bos,c.run)>ard.S+1e-6))continue;
    const r=tMach(o,c,cx,on?ardindan(ctx,on,on.aile):ctx,b,fast);
    if(!ard)return r;
    if(!r||r.C>ard.S+1e-6)continue;
    const ao=cx.byId[ard.id],y=tMach(ao,ao.c.find((/** @type {any} */x)=>x.m===m&&!x.fas),cx,ardindan(ctx,r,o.aile),{s:ard.S,why:ard.why,fin:-Infinity,finRef:null},true);
    if(y&&y.su<=ard.su+1e-9)return r;
  }
  return null;
}
/* Tezgâhın r işinden hemen sonraki hâli: boş anı, son ailesi ve son işi. Kullanım ve kilitler ortaktır. */
/** @param {any} ctx @param {any} r @param {string|undefined} aile */
function ardindan(ctx,r,aile){const x=Object.create(ctx);x.av={[r.m]:r.C};x.lastFam={[r.m]:aile};x.lastId={[r.m]:r.id};return x;}
/* 3457: motorun 'zaman' nedeni (aday tezgâh var, ufukta yer yok) aday tezgâhların ufuktaki ölçüsüyle tek alt nedene iner. Ölçü burada tek
   yerdedir: sunucunun yerleşmeme iletisi (plan-cozucusu zamanOlcumu, 2780 zamanNedeni) ve Kokpit'in plan kaydı (degerlendir.js planKaydi)
   aynısını okur. Açık saat vardiya takvimi, tatil ve duruş düşülmüş işleme süresidir (rw); işçi kısıtı checkUse'un kalıcı ret koşuludur;
   hazırlık tek parçadır ve tezgâhın kesintisiz bloğunda biter (2785 b). plan verilirse tezgâhın ufukta kalan boş saati de ölçülür. */
/** @param {Derleme} [cx] @param {any} [o] @param {any} [plan] */
function zamanOlcusu(cx,o,plan){
  const st=cx.st,H=HDAYS*24;
  const mr=cx.mat.res[o.job],mt=mr&&mr.op?mr.op[o.id]:null;
  const adaylar=(o.c||[]).filter(c=>!c.fas&&cx.M[c.m]).map(c=>{
    const M=cx.M[c.m],d=M.opOran;
    /* 5188: iş kişisiz sürmez; tezgâhın açık dilimlerinde kişinin arada boşluk olmadan bulunduğu en uzun süre işten kısaysa neden kişidir. */
    let kisi=null;
    if(d>0){
      const cG=cx.capG&&cx.capG[M.grup],kisili=k=>(M.isiksiz&&!M.smask[k])||(M.kisiler?M.kav[k]>0:cx.capTot[k]>=d-1e-6&&(!cG||cG[k]>=d-1e-6));
      let sure=0,enUzun=0;
      for(let k=Math.max(0,Math.floor(st.now/SL));k<NS;k++)if(M.rmask[k]){if(kisili(k))sure+=SL;else{enUzun=Math.max(enUzun,sure);sure=0;}}
      /* takvimin sonunda süren en uzun aralık takvimle kesilmiştir, kişiyle değil: üst sınır bilinmez */
      if(sure>enUzun)enUzun=Infinity;
      kisi={gerekSaat:o.fai?Math.max(0,c.run-c.cyc):+c.run||0,enUzunSaat:enUzun};}
    const personelYok=kisi!==null&&!(kisi.enUzunSaat>0);
    let blok=null,ayarci=null;
    if(+c.su>0){
      const ileri=(M.sblok||[]).filter(([,z])=>z>st.now);
      blok={gerekSaat:+c.su,enUzunSaat:ileri.reduce((x,[a,z])=>Math.max(x,workIn(M.sw,Math.max(a,st.now),z)),0)};
      if(!o.ayarsiz&&o.ayarSaat!==0){
        const bm=mask(ileri);let sure=0,enUzun=0;
        for(let k=Math.max(0,Math.floor(st.now/SL));k<NS;k++){
          if(!bm[k]){sure=0;continue;}
          if(!M.smask[k])continue;
          if(cx.capAyar[k]>=1-1e-6){sure+=SL;if(sure>enUzun)enUzun=sure;}else sure=0;}
        ayarci={gerekSaat:o.ayarSaat!=null&&o.ayarSaat<+c.su?o.ayarSaat:+c.su,enUzunSaat:enUzun};}}
    const acikSaat=workIn(M.rw,st.now,H);
    let bosSaat=null;
    if(plan&&plan.ops){
      /* tezgâhın dolu saati plan başına bir kez sayılır: çok adım yerleşmediğinde her adım için bütün planı taramaz */
      if(!plan.doluSaat)Object.defineProperty(plan,'doluSaat',{value:{},enumerable:false,writable:true});
      let dolu=plan.doluSaat[c.m];
      if(dolu==null){dolu=0;for(const id in plan.ops){const r=plan.ops[id];if(r.fas||r.m!==c.m||!isFinite(r.S)||!isFinite(r.C)||r.C<=st.now)continue;dolu+=workIn(M.rw,Math.max(r.S,st.now),Math.min(r.C,H));}plan.doluSaat[c.m]=dolu;}
      bosSaat=Math.max(0,acikSaat-dolu);}
    return {m:String(c.m),ad:M.ad==null?null:String(M.ad),acikSaat,sureSaat:(+c.su||0)+(+c.run||0),personelYok,kisi,blok,ayarci,bosSaat};});
  return {ufukGun:HDAYS,malzemeHazirSaat:st.w.mat==='sert'&&mt!=null&&isFinite(mt)?mt:st.w.mat==='sert'&&mt!=null?Infinity:null,adaylar};
}
/* 3457: ölçüden tek alt neden; sıra 2780 zamanNedeni'nin sırasıdır (malzeme, vardiya, kişi, hazırlık bloğu, ayarcı, süre, dolu) ve
   plan-zaman-tanisi.test.ts ikisinin aynı nedene indiğini sınar. gerek ve mevcut saattir; ölçülemeyen null. Infinity kayda yazılmaz. */
/** @param {any} [z] */
function zamanTanisi(z){
  const s=x=>x==null||!isFinite(x)?null:Math.round(x*100)/100;
  if(!z)return {alt:'bilinmiyor'};
  if(z.malzemeHazirSaat!==null&&z.malzemeHazirSaat>=z.ufukGun*24)return {alt:'malzeme',ufukGun:z.ufukGun,mevcut:s(z.malzemeHazirSaat)};
  const l=z.adaylar;if(!l.length)return {alt:'bilinmiyor'};
  const yaz=(alt,a,gerek,mevcut)=>({alt,m:a.m,ad:a.ad,gerek:s(gerek),mevcut:s(mevcut),ufukGun:z.ufukGun});
  if(l.every(a=>!(a.acikSaat>0)))return yaz('vardiya',l[0],null,0);
  const vardiyali=l.filter(a=>a.acikSaat>0);
  if(vardiyali.every(a=>a.personelYok))return yaz('kisi',vardiyali[0],null,null);
  const kisiSigmaz=a=>a.personelYok||(a.kisi!=null&&a.kisi.gerekSaat>a.kisi.enUzunSaat+1e-9);
  if(vardiyali.every(kisiSigmaz)){const p=vardiyali.filter(a=>!a.personelYok).reduce((x,y)=>y.kisi.enUzunSaat>x.kisi.enUzunSaat?y:x);return yaz('kisi',p,p.kisi.gerekSaat,p.kisi.enUzunSaat);}
  const personelli=vardiyali.filter(a=>!kisiSigmaz(a));
  const blokSigmaz=a=>a.blok!=null&&a.blok.gerekSaat>a.blok.enUzunSaat+1e-9;
  if(personelli.every(blokSigmaz)){const p=personelli.reduce((x,y)=>y.blok.enUzunSaat>x.blok.enUzunSaat?y:x);return yaz('hazirlik',p,p.blok.gerekSaat,p.blok.enUzunSaat);}
  const ayarSigmaz=a=>blokSigmaz(a)||(a.ayarci!=null&&a.ayarci.gerekSaat>a.ayarci.enUzunSaat+1e-9);
  if(personelli.every(ayarSigmaz)){const p=personelli.filter(a=>!blokSigmaz(a)).reduce((x,y)=>y.ayarci.enUzunSaat>x.ayarci.enUzunSaat?y:x);return yaz('ayarci',p,p.ayarci.gerekSaat,p.ayarci.enUzunSaat);}
  const uygun=personelli.filter(a=>!ayarSigmaz(a));
  if(uygun.every(a=>a.sureSaat>a.acikSaat)){const p=uygun.reduce((x,y)=>y.acikSaat>x.acikSaat?y:x);return yaz('sure',p,p.sureSaat,p.acikSaat);}
  const p=uygun.reduce((x,y)=>(y.bosSaat??-1)>(x.bosSaat??-1)?y:x);
  return yaz('dolu',p,p.sureSaat,p.bosSaat);
}
/** @param {Derleme} [cx] @param {any} [ctx] @param {any} [r] */
function commit(cx,ctx,r){
  ctx.P[r.id]=r;
  if(r.fas){(ctx.fas[r.m.slice(1)]=ctx.fas[r.m.slice(1)]||[]).push([r.S,r.C]);return;}
  const M=cx.M[r.m];yerDegisti(cx,ctx,r.m);kisiIsi(cx,ctx,r);ctx.av[r.m]=Math.max(ctx.av[r.m]||0,r.C);ctx.lastFam[r.m]=cx.byId[r.id].aile;ctx.lastId[r.m]=r.id;
  addUse(cx,ctx.u,M,r,cx.byId[r.id].aparat);
  if(r.takim){ctx.omur=ctx.omur||{};for(const t of r.takim)ctx.omur[t.id]=t.sonra;}
}
/* 4818: işin istasyonda elle verilen yeri. Tezgâh adıma artık uygun değilse (rota değişti, tezgâh kapandı) yer yok sayılır; tezgâhta çalışma
   saati yoksa da iş plansız kalmaz: kuralla başka tezgâha gider, plan uyarısı söyler (siraUyarilari). */
/** @param {MotorDurumu} st @param {any} o @returns {{m: string, n: number}|null} */
function istYeri(st,o){const y=st.istYer&&st.istYer[o.id];return y&&o.c.some((/** @type {any} */c)=>!c.fas&&c.m===y.m)?y:null;}
/** @param {any} [o] @param {MotorDurumu} [st] @param {any} [opt] @param {any} [base] */
function candM(o,st,opt,base){
  if(st.locks[o.id])return o.c.filter(c=>c.m===st.locks[o.id].m);
  if(st.pref[o.id])return o.c.filter(c=>c.m===st.pref[o.id]);
  const b=base&&base.ops[o.id];
  return o.c.filter(c=>!c.opt||(b&&(b.m===c.m||(opt.fasonM&&b.m===opt.fasonM))));
}
/** @param {Derleme} [cx] @param {any} [ctx] @param {any} [j] */
function remH(cx,ctx,j){let h=0;for(const o of j.ops)if(!ctx.P[o.id]){const m=o.c.filter(c=>!c.fas).map(c=>c.su+c.run);h+=m.length?Math.min(...m):24;}return h;}
/* İş yerine konur: elle sıranın tezgâhında (ctx.dizi) zaman sırasındaki yerine, ötekinde tezgâhın sonuna. */
/** @param {Derleme} cx @param {any} ctx @param {any} r */
function yerineKoy(cx,ctx,r){
  if(r.fas||!ctx.dizi||!(ctx.dizi[r.m]||ctx.sirali.has(r.id))){commit(cx,ctx,r);return;}
  const l=ctx.dizi[r.m]=ctx.dizi[r.m]||[],o=cx.byId[r.id];let i=l.length;while(i>0&&l[i-1].S>r.S)i--;
  l.splice(i,0,{id:r.id,m:r.m,S:r.S,C:r.C,su:r.su,why:r.why,aile:o.aile});
  ctx.P[r.id]=r;yerDegisti(cx,ctx,r.m);kisiIsi(cx,ctx,r);addUse(cx,ctx.u,cx.M[r.m],r,o.aparat);
  if(r.takim){ctx.omur=ctx.omur||{};for(const t of r.takim)ctx.omur[t.id]=t.sonra;}
}
/* 4818: istasyonda elle sıradaki işler, listedeki yeriyle; once: o işten önce yerleşmesi gerekenler (listede kendinden hemen önceki). Listede
   olmayan öncül de katılır, kendi tezgâhının listesinden sonra gelir: yoksa ardılını bekleyen iş, o listeyi geciktirirdi. */
/** @param {Derleme} cx @param {Set<string>} U @param {any} base @returns {{l: [string, number][], once: Map<string, string[]>}} */
function istasyonSirasi(cx,U,base){
  /** @type {Map<string, number>} */const no=new Map();/** @type {Map<string, string[]>} */const once=new Map();
  /** @type {[string, {m: string, n: number}][]} */const l=[];/** @type {Record<string, string>} */const son={};
  if(cx.st.istYer)for(const id of U){const y=istYeri(cx.st,cx.byId[id]);if(y)l.push([id,y]);}
  l.sort((a,b)=>a[1].n-b[1].n);
  for(const [id,y] of l){no.set(id,y.n);if(son[y.m])once.set(id,[son[y.m]]);son[y.m]=id;}
  /** @type {(id: string, n: number) => void} */
  const oncul=(id,n)=>{for(const [p] of cx.byId[id].pr)if(U.has(p)&&!no.has(p)){const t=base&&base.ops[p];no.set(p,n);
    once.set(p,(t&&!t.fas?[t.m]:cx.byId[p].c.map((/** @type {any} */c)=>c.m)).flatMap((/** @type {string} */m)=>son[m]||[]));oncul(p,n);}};
  for(const [id,y] of l)oncul(id,y.n);
  return {l:[...no].sort((a,b)=>a[1]-b[1]),once};
}
/* Elle sıradaki emirlerin yerleşecek işleri, sıra numarasıyla. Sıradaki işin listede olmayan başka emirdeki öncülü onun sırasını alır:
   yoksa öne alınan emir, sırası olmayan işlerin arkasında beklerdi. */
/** @param {Derleme} cx @param {Set<string>} U @returns {[string, number][]} */
function elleSirasi(cx,U){
  const sr=cx.st.sira;if(!sr||!Object.keys(sr).length)return [];
  /** @type {Map<string, number>} */const y=new Map();
  for(const id of U){const j=cx.byId[id].job;if(Object.hasOwn(sr,j))y.set(id,sr[j]);}
  /** @type {(id: string, n: number) => void} */
  const oncul=(id,n)=>{for(const [p] of cx.byId[id].pr)if(U.has(p)&&!y.has(p)){y.set(p,n);oncul(p,n);}};
  const l=[...y].sort((a,b)=>a[1]-b[1]);for(const [id,n] of l)oncul(id,n);
  return y.size===l.length?l:[...y].sort((a,b)=>a[1]-b[1]);
}
/* Yer ayırma: iş tezgâhın boş anını ilerletmeden yerleşir (kilit gibi); önüne sığan iş yine önce yapılır. */
/** @param {Derleme} cx @param {any} ctx @param {any} r */
function yerAyir(cx,ctx,r){
  if(r.fas){commit(cx,ctx,r);return;}
  ctx.P[r.id]=r;yerDegisti(cx,ctx,r.m);kisiIsi(cx,ctx,r);(ctx.kilit[r.m]=ctx.kilit[r.m]||[]).push([r.S,r.C,r.id]);addUse(cx,ctx.u,cx.M[r.m],r,cx.byId[r.id].aparat);
}
/** @param {Derleme} cx @param {any} ctx @param {any} r */
function yerBirak(cx,ctx,r){
  delete ctx.P[r.id];
  if(r.fas){const l=ctx.fas[r.m.slice(1)]||[],i=l.findIndex((/** @type {number[]} */x)=>x[0]===r.S&&x[1]===r.C);if(i>=0)l.splice(i,1);return;}
  yerDegisti(cx,ctx,r.m);kisiIsi(cx,ctx,r,true);const l=ctx.kilit[r.m],i=l.findIndex((/** @type {any[]} */x)=>x[2]===r.id);if(i>=0)l.splice(i,1);
  addUse(cx,ctx.u,cx.M[r.m],r,cx.byId[r.id].aparat,-1);
}
/* İşin, d anına kadar biten en geç yeri; erken verilirse en erken yeri. Bitiş başlangıçla birlikte ilerlediği için ikiye bölerek aranır; en
   erken yeri bile d'yi aşıyorsa null. */
/** @param {any} o @param {any} c @param {Derleme} cx @param {any} ctx @param {any} b @param {number} d @param {boolean} [erken] */
function sonaYasla(o,c,cx,ctx,b,d,erken){
  /** @param {number} s */
  const dene=s=>{const bb={...b,s:Math.max(b.s,s)};return c.fas?tFason(o,c,cx,ctx,bb):tMach(o,c,cx,ctx,bb,false);};
  let en=dene(b.s);if(!en||en.C>d+1e-6)return null;
  if(erken)return en;
  let alt=en.S,ust=d;
  for(let i=0;i<24&&ust-alt>SL/2;i++){const orta=(alt+ust)/2,r=dene(orta);if(r&&r.C<=d+1e-6){en=r;alt=Math.max(orta,r.S);}else ust=orta;}
  return en;
}
/* Kişinin kilitlediği adım saatinde durur; öncülü o saate yetişmezse plan sıra ihlaliyle çıkar ve kilit oynamadığı için onarılamaz. İleri
   dağıtım bunu güvenceye alamaz: başlangıcı ileride olan iş sırası gelene dek seçilmez, o arada tezgâh dolar. Bu yüzden kilitli adımın
   yerleşmemiş öncülleri dağıtımdan önce, kilitten geriye doğru, sığdıkları en geç yere yerleşir. En geç yer bilerek seçilir: en erkene
   çekilen zincir öteki işlerin önüne geçer, ölçümde gecikmeyi daha çok artırdı. Zincir sığmıyorsa hiçbir yeri ayrılmaz, işler olağan
   dağıtıma kalır (öncülü geride kalan iş yeri ayrılmış ardılından sonra bitseydi kilitsiz işte de sıra bozulurdu).
   Öncülü zincirin dışından, yeri belli olmayan bir iş de bekliyorsa (bölünen parti, paralel pay) en geç yer o işi kilide kadar boşuna
   bekletir. Zincir sığdıktan sonra böyle öncül, kendi öncülleriyle birlikte, sığdığı en erken yere çekilir; öne gelemeyen yerinde kalır.
   Önce en geç yere dizmek gerekir: en erken yer öncüllerin süresini bilmeden seçilirse öncüller sığmaz, zincir boşa düşer. */
/** @param {Derleme} cx @param {any} ctx @param {any[]} kilitler @param {any} opt @param {any} base */
function kilitZincirleri(cx,ctx,kilitler,opt,base){
  const st=cx.st,tas=+cx.A.tasimaSaat||0;
  const elle=kilitler.filter(kr=>{const lk=st.locks[kr.id];return lk&&!lk.gecici;}).sort((a,b)=>a.S-b.S||(a.id<b.id?-1:a.id>b.id?1:0));
  ctx.eksikli=true;
  for(const kr of elle){/** @type {any[]} */const konan=[];
    /** @type {(id:string,son:number)=>boolean} */
    const yetisir=(id,son)=>{const yerli=ctx.P[id];
      if(yerli)return yerli.C+(yerli.fas?0:tas)<=son+1e-6;
      const o=cx.byId[id],b=o&&!ctx.bitissiz.has(id)&&predBound(o,cx,ctx);if(!b)return false;
      const enGec=(/** @type {any[]} */l)=>{let en=null;for(const c of l){const r=sonaYasla(o,c,cx,ctx,b,son-(c.fas?0:tas));if(r&&(!en||r.S>en.S))en=r;}return en;};
      // 4818: istasyonda elle sıradaki öncül kendi makinesinde kalır; kilide orada yetişmiyorsa öteki makineler denenir.
      const adaylar=candM(o,st,opt,base),y=istYeri(st,o),en=(y&&enGec(adaylar.filter((/** @type {any} */c)=>c.m===y.m)))||enGec(adaylar);
      if(!en)return false;
      en.why={t:'kilit-oncul',r:kr.id};yerAyir(cx,ctx,en);konan.push(en);
      return o.pr.every((/** @type {[string,string]} */[pid])=>yetisir(pid,en.S));};
    if(!cx.byId[kr.id].pr.every((/** @type {[string,string]} */[pid])=>yetisir(pid,kr.S))){for(const r of konan)yerBirak(cx,ctx,r);continue;}
    /** @type {Record<string,1>} */const one={};
    /** @type {(id:string)=>void} */
    const isaretle=id=>{if(one[id])return;one[id]=1;for(const [pid] of cx.byId[id].pr)if(konan.some(r=>r.id===pid))isaretle(pid);};
    for(const r of konan)if((cx.succ[r.id]||[]).some((/** @type {[string,string]} */[s])=>!ctx.P[s]))isaretle(r.id);
    // Öncül ardılından önce bittiği için başlangıç sırası öncülü önce getirir.
    for(const r of konan.filter(x=>one[x.id]).sort((a,b)=>a.S-b.S||a.C-b.C)){
      yerBirak(cx,ctx,r);const o=cx.byId[r.id],b=predBound(o,cx,ctx);let en=null;
      if(b)for(const c of candM(o,st,opt,base)){if(c.m!==r.m&&istYeri(st,o))continue;const y=sonaYasla(o,c,cx,ctx,b,r.C,true);if(y&&(!en||y.C<en.C))en=y;}
      // Öne gelen işin nedeni ayrıdır (o:1): ekran "en geç saate kondu" demesin.
      if(en&&(en.S<r.S-1e-6||en.C<r.C-1e-6)){en.why={...r.why,o:1};yerAyir(cx,ctx,en);}else yerAyir(cx,ctx,r);}
  }
  ctx.eksikli=false;
}
/** @param {any} [r] @param {Derleme} [cx] @param {any} [ctx] @param {any} [opt] */
function prio(r,cx,ctx,opt){
  const st=cx.st,w=st.w,j=cx.jobs[r.job],p=Math.max(.25,r.su+r.run),pw=isAgirligi(j);let v;
  const due=j.dueB==null?j.due:j.dueB;
  /* terminsiz iş en sona: termini yokken 0. saatte sayılsaydı en acil olurdu */
  if(w.rule==='edd')v=1e4-(due==null?1e4:due)/10;
  else if(w.rule==='kar'){const g=j.gelir==null?1e5:j.gelir;v=(g/1e5)*pw/Math.max(1,remH(cx,ctx,j));}
  else if(w.rule==='cr'){const rem=remH(cx,ctx,j);v=1e3/Math.max(.05,((due||1e4)-r.S)/Math.max(1,rem)+1);}
  /* 776 b: önce iş ağırlığı (öncelik sınıfı ya da bedel kipinde bedel ağırlığı), eşitte erken teslim; terminsiz en sonda.
     Değer 1e5'in altında kalır: boost onu geçer */
  else if(w.rule==='oncelik')v=Math.min(8,pw)*1e4+1e4-Math.min(1e4,due==null?1e4:Math.max(0,due));
  else if(w.rule==='spt')v=1e3/p;
  /* ilk gelen: serbest bırakılma anı, yoksa siparişin sırası (kayıttaki ekleniş) */
  else if(w.rule==='fifo')v=1e4/(1+Math.max(0,j.rel==null?0:j.rel)+(j.gelisSira||0)*1e-3);
  else{const rem=remH(cx,ctx,j);const sl=Math.max(0,(due||1e4)-rem-r.S);const g=1;
    v=(g*pw/p)*Math.exp(-sl/(w.k1*ctx.pbar))*Math.exp(-r.su/(w.k2*ctx.sbar));}
  if(opt.noise)v*=Math.exp(opt.noise*ctx.rnd.n());
  if(st.boost[j.id])v+=1e6;
  if(opt.boostOps&&opt.boostOps[r.id])v+=1e5;
  return v;
}
function rng(seed){let a=seed>>>0||1;const u=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  return {u,n:()=>{let x=0;for(let i=0;i<6;i++)x+=u();return (x-3)/Math.SQRT2;}};}

/* 3501 a: iş takvim bittiği için mi yerleşmedi? Öyleyse büyük takvim onu yerleştirir. Takvimle geçmeyen nedenler (vardiya, kişi ya da ayarcı
   yok, hazırlık hiçbir bloğa sığmıyor, malzemenin tarihi yok, aday yok, öncülü yerleşmedi) takvimi büyütmez: büyük takvim o işi yine
   yerleştirmez, yalnız hesabı yavaşlatır. Fasonda takvimle geçen tek neden çıkış gününün takvime sığmamasıdır. */
/** @param {any} p @param {Derleme} cx */
function takvimDarMi(p, cx) {
  for (const id of p.fail || []) {
    const x = (p.failNeden || {})[id]; if (x && x.kod !== 'zaman') continue;
    if (x && x.tani) { if (x.tani.alt === 'sure') return true; continue; }
    const o = cx.byId[id]; if (!o) continue;
    const z = zamanOlcusu(cx, o, p), alt = zamanTanisi(z).alt;
    if (alt === 'sure' || alt === 'dolu' || (alt === 'malzeme' && isFinite(z.malzemeHazirSaat))) return true;
    if (alt === 'bilinmiyor' && (o.c || []).some(c => { const f = c.fas && cx.FS[c.m.slice(1)]; return f && !f.hemen && (f.cikisGunleri || []).length > 0; })) return true;
  }
  return false;
}
/* schedule'ın, işi takvim bittiği için yerleştiremeyince takvimi büyütüp baştan çözen biçimi (canlı plan, kıyas). Büyüyen takvim bağlamda
   kalır: sonraki derleme ve değerlendirme aynı takvimi görür; bağlam tek girdiyle çalışır.
   opt.buyumeSonu (an, ms): çağıranın süre sınırı varsa verir. Sonraki turun bu andan sonra biteceği öngörülüyorsa takvim büyütülmez, eldeki
   plan sığmayan işleriyle ve buyumeKesildi işaretiyle döner: süre aşılıp planın hiç yazılmamasındansa birkaç işin yerleşmemesi yeğdir. Öngörü
   son turun süresidir, takvimin büyüme oranıyla çarpılır. */
/** @param {MotorDurumu} st @param {string} mode @param {any} [base] @param {any} [opt] */
function takvimliCoz(st,mode,base,opt){
  const p=takvimliDiz(st,mode,base,opt);
  return mode==='sabit'&&st.gorulen&&!p.buyumeKesildi?kilideYetistir(st,p,base,{...opt,cx:p.cx},st.gorulen):p;
}
/** @param {MotorDurumu} st @param {string} mode @param {any} [base] @param {any} [opt] */
function takvimliDiz(st,mode,base,opt){
  const o=opt||{},son=+o.buyumeSonu;
  takvimPlanaGore(st.w,base&&base.ops);
  /* gun derlemeden sonra okunur: bu turun takvimini derleme kurar (olcekKur), önceki turun takvimi kestirimi iki katına çıkarırdı */
  for(;;){const t0=Date.now(),cx=compile(st),gun=HDAYS,p=schedule(st,mode,base,{...o,cx});
    if(!(p.fail&&p.fail.length)||gun>=TAKVIM_ENCOK||!takvimDarMi(p,cx))return p;
    if(isFinite(son)&&Date.now()+(Date.now()-t0)*Math.min(TAKVIM_ENCOK,gun*2)/gun>son){p.buyumeKesildi=true;return p;}
    if(!takvimBuyut())return p;}
}
/* 5194: bütün payları tek kaynağa düşen adımlar (st.tekPay) için bölünmemiş derleme. Arama her adayda aynı kümeyle yeniden dizer; derleme takvimi
   baştan kurduğu için aynı küme bir kez derlenir ve ilk derlemenin yanında (cx.bolmesiz) saklanır. Derlemenin okuduğu durum değişmişse saklanan
   kullanılmaz: durum alan alan kıyaslanır, dondurma süresini derleme okumaz (pencere araması yalnız onu değiştirir). Arama pencereyi çözüyorsa
   (cx.kesik) iş listesi yine o pencereye kesilir, yoksa her aday bütün planı dizer. */
const BOLMESIZ_SINIRI=4;
const ayniDurum=(/** @type {any} */a,/** @type {any} */b)=>{
  const esit=(/** @type {any} */x,/** @type {any} */y,/** @type {string[]} */haric)=>[...new Set([...Object.keys(x),...Object.keys(y)])].every(k=>haric.includes(k)||x[k]===y[k]);
  return a===b||esit(a,b,['w','tekPay'])&&esit(a.w,b.w,['dondurma']);
};
/** @param {MotorDurumu} st @param {any} cx0 @returns {any} */
function bolmesizDerle(st,cx0){
  olcekKur(st.w);
  const kume=Object.keys(st.tekPay||{}).sort().join('\n')+'\n'+HDAYS,sakli=cx0.bolmesiz;let e=sakli.get(kume);
  if(!e||!ayniDurum(e.st,st)){sakli.delete(kume);if(sakli.size>=BOLMESIZ_SINIRI)sakli.delete(sakli.keys().next().value);
    e={st:{...st,w:{...st.w}},cx:compile(st)};sakli.set(kume,e);}
  const cx={...e.cx,st,bolmesiz:sakli},k=cx0.kesik;if(!k)return cx;
  const pay={...cx0.pencerePaylari,...cx0.otoBolunen};
  return {...cx,kesik:k,pencerePaylari:pay,ops:cx.ops.filter((/** @type {any} */o)=>k[o.id]||(pay[o.id]||[]).some((/** @type {string} */p)=>k[p]))};
}
/* 5189: donuk işler (dondurulmuş bölgede yerinde tutulan sabitler ve dengeKilit'in geçici kilitleri; "Uygula"nın yerinde tuttuğu öteki emirler de onlarla itilir), yalnız biri yerinde kalamıyorsa: süren iş
   uzayıp ya da öndeki donuk iş üstüne bindiyse, ya da öncülü o saatte bitmiyorsa. Hepsi yerinde kalabiliyorsa null. */
/** @param {Derleme} cx @param {MotorDurumu} st @param {any[]} pins @param {any[]} kilitler @param {Record<string,any>} suren @param {Record<string,number>} surenBitis @returns {Map<string,any>|null} */
function donukIsler(cx,st,pins,kilitler,suren,surenBitis){
  const kl=(/** @type {any} */r)=>st.locks[r.id]||{},l=[...pins.filter(r=>r.frz),...kilitler.filter(r=>kl(r).donuk)];if(!l.length)return null;
  l.push(...kilitler.filter(r=>kl(r).yerinde&&!kl(r).donuk));
  const yer=new Map([...pins,...kilitler].map(r=>[r.id,r])),son=surenSonu(cx,suren,surenBitis);
  const bindi=(/** @type {any} */r)=>{if(r.fas)return false;const k=tekIsKaynagi(cx,r.m),b=son[k]>r.S+1e-6;son[k]=Math.max(son[k]||0,r.C);return b;};
  const kalamaz=(/** @type {any} */r)=>bindi(r)||cx.byId[r.id].pr.some((/** @type {[string,string]} */[p,t])=>{const q=yer.get(p);
    return q?onculGec(cx,q,t,r):!!r.kilit&&!!cx.byId[p]&&cx.byId[p].c.length>0;});
  l.sort((a,b)=>a.S-b.S||(a.id<b.id?-1:1));return l.some(kalamaz)?new Map(l.map(r=>[r.id,r])):null;
}
/** @param {Derleme} cx @param {Record<string,any>} suren @param {Record<string,number>} surenBitis @returns {Record<string,number>} */
function surenSonu(cx,suren,surenBitis){/** @type {Record<string,number>} */const son={};for(const m in suren){const k=tekIsKaynagi(cx,m);son[k]=Math.max(son[k]||0,suren[m].C,surenBitis[m]||0);}return son;}
/* Akışlı ardıl ilk partiyle başlar ama öncülünden önce de bitemez (tMach'ın bitiş kuralı; bir dakika yuvarlama payı). */
/** @param {Derleme} cx @param {any} q @param {string} t @param {any} r */
function onculGec(cx,q,t,r){const akisli=t==='o'&&!q.fas,tas=q.fas?0:+cx.A.tasimaSaat||0;return (akisli?q.lot1:q.C)+tas>r.S+1e-6||(akisli&&q.C+tas>r.C+1/60+1e-6);}
/* Donuk işler başlangıç sırasıyla konur. Yerinde kalabilen oynamaz; kalamayan kendi tezgâhında, sırası bozulmadan, süren işin, öndeki donuk
   işin ve öncülünün arkasındaki ilk uygun ana geçer (elle kilidin ve duruşun üstüne binmez; kişi, ayarcı ve aparat ötekiler gibi aranır).
   Öncülü henüz yerleşmemiş ya da yeri bulunamayan iş serbest kalır, motor dizer. */
/** @param {Derleme} cx @param {any} ctx @param {Map<string,any>} donuk @param {Record<string,any>} suren @param {Record<string,number>} surenBitis @param {any} opt */
function donuklariIt(cx,ctx,donuk,suren,surenBitis,opt){
  const son=surenSonu(cx,suren,surenBitis);/** @type {Record<string,string>} */const on={};for(const m in suren)on[tekIsKaynagi(cx,m)]=suren[m].id;
  const birak=new Set();let itildi=false;
  for(const r of donuk.values()){const o=cx.byId[r.id],k=tekIsKaynagi(cx,r.m),M=cx.M[r.m];
    if(o.pr.some((/** @type {[string,string]} */[p])=>birak.has(p)||(!!r.kilit&&!ctx.P[p]&&!!cx.byId[p]&&cx.byId[p].c.length>0))){birak.add(r.id);continue;}
    const sirada=!r.fas&&son[k]>r.S+1e-6;let y=r;
    if(sirada||o.pr.some((/** @type {[string,string]} */[p,t])=>ctx.P[p]&&onculGec(cx,ctx.P[p],t,r))||(itildi&&!r.fas&&checkUse(cx,ctx.u,M,r,o.aparat,o))){
      const c=[...o.c,...(o.elleAday||[])].find(x=>x.m===r.m),b=c&&predBound(o,cx,{...ctx,eksikli:true});
      if(b){const once=b.s;b.s=Math.max(b.s,r.S,r.fas?-Infinity:son[k]||-Infinity);if(b.s>once+1e-9)b.why=sirada&&b.s===son[k]?{t:'tezgah',r:on[k]}:r.why;}
      const z=b&&(c.fas?tFason(o,c,cx,ctx,b):tMach(o,c,cx,ctx,b));
      if(!z){birak.add(r.id);continue;}
      y={...z,pin:1,...(r.kilit?{kilit:1}:{frz:1})};itildi=true;}
    if(!y.fas){son[k]=Math.max(son[k]||0,y.C);on[k]=y.id;}
    if(!y.fas&&(y.kilit||opt.yerTut))kilitKoy(cx,ctx,y);else commit(cx,ctx,y);}
}
/** @param {MotorDurumu} [st] @param {any} [mode] @param {any} [base] @param {any} [opt] */
function schedule(st,mode,base,opt={}){
  /* 3793: tek kaynağa düştüğü için bölünmeyen adım (st.tekPay) eski derlemede hâlâ paylıysa yeniden derlenir */
  const cx0=opt.cx||compile(st),cx=st.tekPay&&Object.keys(cx0.otoBolunen||{}).some(id=>st.tekPay[id])?bolmesizDerle(st,cx0):cx0;
  const ctx={P:{},av:{},lastFam:{},lastId:{},ver:{},cache:{},u:newUse(cx),fas:{},kilit:{},kisi:{},rnd:rng(opt.seed||7),fail:[],neden:{},ayarciRet:{},bitissiz:new Set()};
  const all=cx.ops.filter(o=>o.c.length);let ps=0,ss=0,n=0;for(const o of all){const c=o.c.find(x=>!x.fas);if(c){ps+=c.su+c.run;ss+=c.su;n++;}}
  ctx.pbar=n?ps/n:4;ctx.sbar=n?Math.max(.1,ss/n):.5;
  const now=st.now,frz=now+(st.w.dondurma||0);
  const g=st.gercek||{};
  // sabitler: gerçekleşen, başlamış, dondurulmuş
  const pins=[],kilitler=[],gecmis=new Set();/** @type {Record<string,number>} */const surenBitis={};
  /** @type {Record<string,{id:string,S:number,C:number}>} */const suren={};
  const surenKoy=(/** @type {any} */r)=>{const x=suren[r.m];if(!x||r.C>x.C)suren[r.m]={id:r.id,S:r.S,C:r.C};};
  /* 4869: süren işin tezgâhında kalanına yetecek çalışma saati yoksa (vardiyası tanımsız ya da kurulu takvim kısa) bitişi bilinmez ve
     uydurulmaz: iş nedeniyle yerleşmeyenlere yazılır, ardılı onu bekler, tezgâhına başka iş konmaz; öteki işler olağan dizilir. */
  const bitissizKoy=(/** @type {any} */o,/** @type {any} */M)=>{const acik=M.rw.length>0;ctx.bitissiz.add(o.id);gecmis.add(o.id);ctx.fail.push(o.id);ctx.av[M.id]=Infinity;
    ctx.neden[o.id]={kod:'zaman',tani:{alt:acik?'sure':'vardiya',m:String(M.id),ad:M.ad==null?null:String(M.ad),gerek:null,mevcut:acik?null:0,ufukGun:HDAYS}};};
  /* sunucu: vardiyası tanımsız tezgâhın kuyruktaki işi de yerleşmez, ardılı onu bekler (st.yersiz, emirler.js) */
  const yersiz=st.yersiz||{};
  for(const o of cx.ops){const b=base&&base.ops[o.id],a=g[o.id];
    if(cikarildiMi(st,o.job,o.id)){ctx.bitissiz.add(o.id);gecmis.add(o.id);ctx.fail.push(o.id);ctx.neden[o.id]={kod:'cikarildi'};continue;}
    if(yersiz[o.id]){bitissizKoy(o,cx.M[yersiz[o.id]]);continue;}
    if(a&&a.S!=null){const src=b||{m:a.m,su:0,run:1,lot1:a.lot1!=null?a.lot1:a.S};const M=cx.M[a.m||src.m];
      let r={...src,id:o.id,job:o.job,m:a.m||src.m,S:a.S,pin:1,act:1};
      if(a.C!=null){r.C=a.C;r.Su=Math.min(a.C,src.Su!=null?a.S+(src.Su-src.S):a.S);r.lot1=Math.min(r.C,src.lot1||r.C);r.done=1;}
      else if(M){r.Su=adv(M.sw,a.S,src.su||0);const kb=kalanBitis(M,a);if(kb!=null){r.C=kb;r.Su=Math.min(r.Su,kb);}else r.C=adv(M.rw,Math.max(r.Su,now),Math.max(0,(src.run||0)-workIn(M.rw,r.Su,now)));
        if(!isFinite(r.C)){bitissizKoy(o,M);continue;}
        r.lot1=Math.max(r.Su,src.lot1||r.Su);
        if(r.C>now+1e-9)surenKoy(r);}
      pins.push(r);continue;}
    const kr=kilitYeri(o,st.locks&&st.locks[o.id],cx);if(kr){kilitler.push(kr);continue;}
    if(!b)continue;
    /* tabandaki yeri artık geçmeyen iş (tezgâhtayken fasona alınmış ya da içeri dönmüş adım) sabit kalmaz, yeni yerine dizilir */
    if(o.c.length&&!o.c.some(c=>c.m===b.m||!c.fas===!b.fas)){gecmis.add(o.id);continue;}
    // Saati geçmiş ama gerçekleşme kaydı olmayan tezgâh işi yapılmamıştır: bitti sayılmaz, şimdiden sonraya yeniden yerleşir. Bitmiş
    // sayılanlar: dönüş saati geçen fason (gerçekleşme kaydı yoktur), tabana bitmiş diye konan adım (bitti) ve gerçekleşeni olan iş (act).
    if(b.C<=now+1e-9){if(b.fas||b.bitti||b.act)pins.push({...b,pin:1,done:1});else gecmis.add(o.id);continue;}
    const hit=!b.fas&&tezgahDuruslari(st,b.m).some(d=>d.from<b.C-1e-9&&d.to>b.S+1e-9&&!(base.downIds||[]).includes(d.id));
    /* 3534: tabanın duruş listesi her yolda gelmez: kayıtlı planı çözen yol (lnsDecode) bütün duruşları bilinir sayar, kayıtlı planda
       liste de yoktur, kimlik sıradandır. Tabandaki iş bugünkü takvimle (yeni duruş, kısalan vardiya) daha geç bitiyorsa plan bunu
       bilmiyordur: süren iş uzar, donuk iş sabit kalmaz. Daha erken bitmesi (takım değişimi, ek mesai) işi oynatmaz. */
    const Mb=!b.fas&&cx.M[b.m],uzar=!!Mb&&adv(Mb.rw,adv(Mb.sw,b.S,b.su||0),b.run)>b.C+1e-6;
    if(b.S<now-1e-9){
      /* 3335-2b: kişi yeniden planlama istediyse (st.geride: işlem -> 1) başlaması geçmiş, başlamamış iş çalışıyor sayılmaz; saati geçmiş iş
         gibi şimdiden sonraya yeniden dizilir, ardılı da aşağıdaki kuralla (B-2499-7) sabit kalmaz. */
      if(st.geride&&st.geride[o.id]){gecmis.add(o.id);continue;}
      /* 3519-1 a: plana göre süren iş yerinde ve başlangıcında kalır, işleme süresi adımın bugünkü verisinden yenilenir. Tabandaki süre
         planın kurulduğu andaki adedindir: emir bölününce ya da adedi düzeltilince iş eski süresiyle kalır, plan bitişi yanlış gösterirdi.
         Ayar yapılmış sayılır, tabandaki süresiyle kalır. Yenilenen bitiş şimdiyi aşmıyorsa iş bitmiş sayılmaz (kaydı yok): saati geçmiş
         iş gibi şimdiden sonraya yeniden dizilir; tezgâhında süresine yetecek çalışma saati kalmamış iş de öyle (4869). */
      const M=cx.M[b.m],c=M&&[...o.c,...(o.elleAday||[])].find(x=>x.m===b.m&&!x.fas);
      const run=c?(o.fai?Math.max(0,c.run-c.cyc):c.run):b.run,yeni=Math.abs(run-b.run)>1e-6;
      if(M&&(hit||yeni||uzar)){const Su=adv(M.sw,b.S,b.su),C=adv(M.rw,Su,run);
        if(!isFinite(C)||(yeni&&!(C>now+1e-9))){gecmis.add(o.id);continue;}
        const r={...b,run,Su,C,lot1:yeni?Math.min(C,adv(M.rw,Su,Math.min(run,ilkRun(o,c,cx)))):Math.min(C,b.lot1),pin:1};
        if(hit||(uzar&&!yeni))r.kesik=1;
        surenBitis[b.m]=Math.max(surenBitis[b.m]||0,C);surenKoy(r);
        pins.push(r);}
      else{pins.push({...b,pin:1});if(M)surenKoy(b);}continue;}
    if(b.S<frz-1e-9&&!hit&&!uzar&&!opt.noFreeze&&mode!=='sabit-mc')pins.push({...b,pin:1,frz:1});
  }
  /* 3538 b: tezgâhta süren iş (başlamış ya da plana göre süren) uzayıp aynı tezgâhta elle kilitli sonraki işin üstüne binerse süren iş
     yerinde kalır: dönen iş gerçektir, kilit niyettir. Kilitli iş süren işin bitişine kayar, nedeni (kilit-kaydi, o: kilidin eski saati)
     planla kaydedilir, kilidi kaydedilen planla yeni saate taşınır. Arkasındaki kilitli iş de üst üste binmeyecek kadar kayar. Geçici
     kilit (değişikliği uygula, denge ufku) burada kaymaz: üstüne binildiğini yerindeTutarakCoz görür, kilidi kaldırıp işi yeniden dizer. */
  for(const m in suren){const s=suren[m];let son=s.C,on=s.id;
    const sira=kilitler.map((kr,i)=>[kr,i]).filter(([kr])=>kr.m===m&&kr.S>s.S+1e-9&&!(st.locks[kr.id]&&st.locks[kr.id].gecici)).sort((a,b)=>a[0].S-b[0].S);
    for(const [kr,i] of sira){if(kr.S>=son-1e-6)break;
      const M=cx.M[m],y=M&&kilitYeri(cx.byId[kr.id],{m,S:openAt(kr.su>0?M.sw:M.rw,son)},cx);if(!y)break;
      y.why={t:'kilit-kaydi',r:on,o:kr.S};kilitler[i]=y;son=y.C;on=y.id;}
    if(son>s.C+1e-9)surenBitis[m]=Math.max(surenBitis[m]||0,son);}
  /* B-2499-7: başvuru planından sabitlenen (geçmişte kalmış ya da donuk) iş öncülü o saatte hazır değilse olmuş sayılamaz: öncülü başlamış
     ve hâlâ sürüyorsa ya da öncülü bu yüzden yeniden diziliyorsa sabit bırakılmaz, yeniden dizilir. Öncülü hiç sabitlenmemişse (sunucu
     kuyruğunda olmayan adım "şimdi bitti" diye tabana girer, plan-girdisi) dokunulmaz. Yoksa başlamış emrin sonraki adımları eski
     saatlerinde "bitti" sayılır, plandan düşer ve tezgâhta başlamış işle çakışır. Gerçekleşen (act) iş sunucunun bilgisidir, dokunulmaz.
     Saati geçtiği için yeniden dizilen işin ardılı da aynı nedenle sabit kalmaz. */
  {const yer={},dus=new Set(gecmis);for(const r of pins)yer[r.id]=r;for(const r of kilitler)yer[r.id]=r;
    for(let deg=true;deg;){deg=false;for(const id in yer){const r=yer[id];if(r.act||r.kilit)continue;const o=cx.byId[id];if(!o)continue;
      for(const [p,t] of o.pr){const q=yer[p];
        if(q?!r.frz&&!((t==='o'&&!q.fas?q.lot1:q.C)<=r.S+1e-6):dus.has(p)){delete yer[id];dus.add(id);deg=true;break;}}}}
    for(let i=pins.length-1;i>=0;i--)if(dus.has(pins[i].id))pins.splice(i,1);}
  /* 3301-4: yerTut kipinde (teklif denemesi, plan dondurulmuş) donuk tezgâh işi kilit gibi yer tutar: tezgâhın boş anını ilerletmez, yeni iş
     aradaki ilk boşluğa sığar. Yoksa yeni iş tezgâhtaki en geç işin arkasına düşer (ileri tarihli tek iş teklifi haftalarca öteler). */
  const donuk=donukIsler(cx,st,pins,kilitler,suren,surenBitis),oteki=(/** @type {any} */r)=>!donuk||!donuk.has(r.id);
  pins.sort((a,b)=>a.S-b.S).filter(oteki).forEach(r=>{if(opt.yerTut&&r.frz&&!r.fas)kilitKoy(cx,ctx,r);else commit(cx,ctx,r);});
  kilitler.filter(oteki).forEach(r=>kilitKoy(cx,ctx,r));
  if(donuk)donuklariIt(cx,ctx,donuk,suren,surenBitis,opt);
  /* 5186: firmadaki iş, öteki işler dizilmeden yerini alır; önce dizilen acil iş dolu firmayı boş görmesin */
  for(const o of cx.ops){const c=o.c[0];if(!c||c.gidis==null||ctx.P[o.id]||!o.pr.every(([p])=>ctx.P[p]))continue;const r=timing(o,c,cx,ctx,false);if(r)commit(cx,ctx,r);}
  /* sunucu (669 a): yeri sabit iş tam saatinde durur, tezgâhın boş anını ilerletmez (kilit gibi); ardılı bitişini bekler */
  for(const id in st.sabitYer||{}){const a=st.sabitYer[id];if(ctx.P[id]||!cx.byId[id]||!cx.M[a.m])continue;
    kilitKoy(cx,ctx,{id,job:cx.byId[id].job,m:a.m,S:a.S,Su:a.S,C:a.C,lot1:a.lot1!=null?Math.min(a.C,a.lot1):a.C,su:0,run:a.C-a.S,pin:1,kilit:1,why:{t:'sabit'}});}
  if(opt.tut)gorulenYereKoy(cx,ctx,opt.tut);
  /* Tabandaki sırayı izleyen kiplerde iş zaten kilitten önceki yerindedir; yeri yalnız baştan dağıtımda ayrılır. */
  if(mode==='dagit')kilitZincirleri(cx,ctx,kilitler,opt,base);
  const U=new Set(cx.ops.filter(o=>!ctx.P[o.id]&&!ctx.bitissiz.has(o.id)&&o.c.length).map(o=>o.id));
  /* 4869: bitişi bilinmeyen işin ardılları baştan düşer; tezgâh sırasının başında kalsalardı arkalarındaki işler sırasını yitirirdi */
  if(ctx.bitissiz.size){const l=[...ctx.bitissiz];for(let i=0;i<l.length;i++)for(const [id] of cx.succ[l[i]]||[])if(U.delete(id)){ctx.fail.push(id);ctx.neden[id]={kod:'oncul',oncul:l[i]};l.push(id);}}
  /* 3793: otomatik bölmenin payı önceki payı yerleşince (ya da yerleşemeyince) hazırdır; sıra predBound'da */
  const ready=o=>o.pr.every(([p])=>ctx.P[p])&&(!o.oncekiPay||!!ctx.P[o.oncekiPay]||!U.has(o.oncekiPay));
  /* 763: adaylardan birinin bedeli bilinmiyorsa (saat ücreti ya da fason fiyatı boş) o adımda bedel kıyaslanmaz; boş bedel 0 sayılsaydı
     ücretsiz tezgâh en ucuz görünür ve hep o seçilirdi. Seçim yalnız bitişle yapılır. */
  const evalOp=(o,fast)=>{const rs=[];const cs=candM(o,st,opt,base);if(!cs.length)ctx.neden[o.id]={kod:'aday'};
    for(const c of cs){let r;
      if(fast&&!c.fas){const key=o.id+'|'+c.m,ce=ctx.cache[key];if(ce&&ce.v===(ctx.ver[c.m]||0))r=ce.r;else{r=timing(o,c,cx,ctx,true);ctx.cache[key]={v:ctx.ver[c.m]||0,r};}}
      else r=timing(o,c,cx,ctx,false);
      if(r)rs.push([c,r]);}
    /* 4301: bütün adaylar ayarcısız tezgâh olduğu için yerleşmediyse neden 'ayarci'dır (takvimDarMi yalnız 'zaman'a bakar, takvim büyümez) */
    {const y=ctx.ayarciRet&&ctx.ayarciRet[o.id];if(!rs.length&&cs.length&&y&&cs.every(c=>y.has(c.m))){const M=cx.M[cs[0].m];ctx.neden[o.id]={kod:'ayarci',m:String(cs[0].m),ad:M&&M.ad!=null?String(M.ad):null};}}
    const bedelli=rs.every(([,r])=>r.cost!=null);let best=null;const alts=[];
    for(const [c,r] of rs){
      const chg=base&&base.ops[o.id]&&base.ops[o.id].m!==c.m?st.w.lam:0;
      const J=(1-st.w.alpha)*r.C*1000+(bedelli?st.w.alpha*r.cost:0)+chg;alts.push({m:c.m,S:r.S,C:r.C,cost:r.cost,J});
      if(!best||J<best.J)best={...r,J};}
    if(best)best.alts=alts;return best;};
  /* 4824: elle sıradaki işler, sırasız işlerden önce ve sıra numarasıyla yerleşir; öncülü henüz yerleşmemiş olan, öncülü yerleşince sırasıyla
     girer. Böylece önde olan iş arkadakinden hiç etkilenmez ve üç yol (baştan dağıtım, kayıtlı planı yeniden dizme, arama) aynı kuralla
     çalışır. Kayıtlı planı çözen yolda iş plandaki tezgâhında kalır. Elle taşıma ve kayıtlı planın yeniden okunması sırayı dayatmaz
     (st.siraKur yok): orada yalnız plandaki yeri olmayan iş sırayla yerleşir. */
  /** @type {[string, number][]} */let istBekleyen=[],bekleyen=[];/** @type {Map<string, string[]>} */let once=new Map();
  const siraKur=()=>{const y=istasyonSirasi(cx,U,base);istBekleyen=y.l;once=y.once;const ist=new Set(y.l.map(x=>x[0]));
    bekleyen=elleSirasi(cx,ist.size?new Set([...U].filter(id=>!ist.has(id))):U);
    if(ist.size||bekleyen.length){ctx.dizi={};ctx.sirali=new Set([...ist,...bekleyen.map(x=>x[0])]);}};
  /** @type {(l: [string, number][], uygun: (id: string) => boolean) => boolean} */
  const siradaki=(l,uygun)=>{let en=null,ek=-1,no=null,dustu=false;
      for(let i=0;i<l.length;i++){const [id,n]=l[i];if(no!==null&&n!==no)break;const o=cx.byId[id];if(!ready(o)||!uygun(id))continue;
        const y=istYeri(st,o),t=y||(mode!=='dagit'&&base&&base.ops[id]),c=t&&o.c.find(x=>x.m===t.m),r=(c&&timing(o,c,cx,ctx))||evalOp(o,false);
        if(!r){ctx.fail.push(id);U.delete(id);l.splice(i--,1);dustu=true;continue;}
        no=n;if(!en||r.S<en.S-1e-9){en=r;ek=i;}}
      if(!en)return dustu;
      yerineKoy(cx,ctx,en);U.delete(en.id);l.splice(ek,1);return true;};
  /* 4818: istasyon sırası emir sırasından önce yerleşir. Tezgâhın listesinde önde olan yerleşmeden arkadaki yerleşmez; listeler birbirini
     bekliyorsa (biri ötekinin öncülünü arkaya almış) düğüm, öncülü hazır olan en öndeki işle çözülür ve uyarı neden yazar. */
  const siradakiler=()=>{while(siradaki(istBekleyen,id=>!(once.get(id)||[]).some(x=>U.has(x)))||siradaki(istBekleyen,()=>true));while(siradaki(bekleyen,()=>true));};
  if(st.siraKur){siraKur();siradakiler();}
  if((mode==='sabit'||mode==='sabit-mc')&&base){
    const seq={};Object.values(base.ops).filter(b=>U.has(b.id)&&!(ctx.sirali&&ctx.sirali.has(b.id))).sort((a,b)=>a.S-b.S).forEach(b=>{(seq[b.m]=seq[b.m]||[]).push(b.id);});
    // hazır olanlar arasından başvuru planında en erken başlayan önce işlenir: personel ve aparat gibi ortak kaynaklar
    // başvurudaki sırayla dağıtılır, plan kendini aynen yeniden üretir
    const key=id=>base.ops[id].S;
    // liste kipinde tezgâh sırası bağlayıcı değil, öncelik sırasıdır: hazır olmayan iş kuyruğu tıkamaz
    const lst=!!opt.liste;
    // hamle kipinde (elle taşıma ve önizleme) öncülünü, örneğin fason dönüşünü bekleyen iş tezgâhı boş bekletmez: bir kez ertelenir
    // (bek: başlayabileceği saat), tezgâh o saate kadar arkadaki işlerle dolar; o saati aşacak iş gelince sıra yine anahtarındır,
    // başka aday kalmayınca en erken başlayabilecek ertelenmiş iş serbest kalır. Arama (lns) bunu kullanmaz: sırayı kendisi kurar.
    const hk=lst&&!!opt.bekletme;
    const bek={},ertelendi=new Set(),bosAn=m=>ctx.av[m]==null?st.now:ctx.av[m];
    for(;;){let bm=null,bi=-1,bk=Infinity;
      for(const m in seq){const q=seq[m];if(!q.length)continue;
        if(m[0]==='@'||lst){for(let i=0;i<q.length;i++){const k=key(q[i]);if(hk&&bek[q[i]]>bosAn(m)+1e-6)continue;if(k<bk&&ready(cx.byId[q[i]])){bk=k;bm=m;bi=i;}if(lst&&k>=bk)break;}continue;}
        const k=key(q[0]);if(k<bk&&ready(cx.byId[q[0]])){bk=k;bm=m;bi=0;}}
      if(bm==null){let en=null;for(const id in bek)if(en==null||bek[id]<bek[en])en=id;if(en==null)break;delete bek[en];continue;}
      const q=seq[bm];let o=cx.byId[q[bi]],c=o.c.find(x=>x.m===bm),r=c&&timing(o,c,cx,ctx);
      if(hk&&r&&!c.fas&&bm[0]!=='@'){
        if(!ertelendi.has(o.id)&&r.S>bosAn(bm)+1e-6&&q.some((id,i)=>i!==bi&&!ertelendi.has(id))){ertelendi.add(o.id);bek[o.id]=r.S;continue;}
        const d=q.find(id=>id!==o.id&&bek[id]!=null&&key(id)<key(o.id)&&r.C>bek[id]+1e-6&&ready(cx.byId[id]));
        if(d){delete bek[d];bi=q.indexOf(d);o=cx.byId[d];c=o.c.find(x=>x.m===bm);r=c&&timing(o,c,cx,ctx);}
        else delete bek[o.id];
      }
      /* B-2483-72: tabandaki tezgâhında yeri yoksa (aday değil ya da zamanlanamıyor) iş düşmez, aşağıdaki dağıtıma kalır */
      if(r){yerineKoy(cx,ctx,r);U.delete(o.id);if(bekleyen.length||istBekleyen.length)siradakiler();}q.splice(bi,1);}
  }
  if(!ctx.dizi){siraKur();siradakiler();}
  let guard=0;
  while(U.size&&guard++<20000){
    const rd=[];for(const id of U){const o=cx.byId[id];if(ready(o))rd.push(o);}
    if(!rd.length)break;
    const ev=[];
    for(const o of rd){const r=evalOp(o,true);if(!r){const f=evalOp(o,false);if(!f){ctx.fail.push(o.id);U.delete(o.id);continue;}ev.push(f);}else ev.push(r);}
    if(!ev.length)continue;
    let tmin=Infinity;for(const r of ev)if(r.C<tmin)tmin=r.C;
    let conf=ev.filter(r=>r.S<tmin-1e-9);if(!conf.length)conf=ev;
    let bi=null,bv=-Infinity;for(const r of conf){const v=prio(r,cx,ctx,opt);if(v>bv){bv=v;bi=r;}}
    const fin=evalOp(cx.byId[bi.id],false);
    if(!fin){ctx.fail.push(bi.id);U.delete(bi.id);continue;}
    fin.idx=bv;yerineKoy(cx,ctx,fin);U.delete(fin.id);if(bekleyen.length||istBekleyen.length)siradakiler();
  }
  for(const id of U){ctx.fail.push(id);const p=(cx.byId[id].pr.find(([q])=>!ctx.P[q])||[])[0];if(p)ctx.neden[id]={kod:'oncul',oncul:p};}
  /* 4402: adayı (tezgâhı ya da fasoncusu) olmayan adım dağıtıma girmez; yerleşmeyenlere nedeniyle yazılır, yoksa plandan sessizce düşerdi
     (Kokpit Engeller onu göremezdi). */
  for(const o of cx.ops)if(!o.c.length&&!ctx.P[o.id]&&!cikarildiMi(st,o.job,o.id)){ctx.fail.push(o.id);ctx.neden[o.id]={kod:'aday'};}
  const fail=[...new Set(ctx.fail)],failNeden={};for(const id of fail)failNeden[id]=ctx.neden[id]||{kod:'zaman'};
  const plan={ops:ctx.P,fail,failNeden,mode,downIds:durusDizini(st).ids};
  /* 3793 (istek 4): otomatik bölmenin bütün payları tek kaynağa düştüyse adım bölünmeden bir kez daha dizilir (st.tekPay kalır: aynı
     durumla sonraki dizmeler de bölmez) */
  if(!opt.tekPayTuru){
    const tek=Object.entries(cx.otoBolunen||{}).filter(([,l])=>{const ms=l.map(p=>ctx.P[p]&&ctx.P[p].m);return ms.length>1&&ms.every(m=>m!=null&&m===ms[0]);}).map(([id])=>id);
    if(tek.length){st.tekPay={...(st.tekPay||{}),...Object.fromEntries(tek.map(id=>[id,1]))};return schedule(st,mode,base,{...opt,cx:bolmesizDerle(st,cx),tekPayTuru:1});}
  }
  if(!opt.noSlack)slack(plan,cx);
  plan.cx=undefined;Object.defineProperty(plan,'cx',{value:cx,enumerable:false,writable:true});
  return plan;
}
function machNext(plan){const n={},p={},by={};for(const r of Object.values(plan.ops))if(!r.fas)(by[r.m]=by[r.m]||[]).push(r);
  for(const m in by){const a=by[m].sort((x,y)=>x.S-y.S);for(let i=0;i<a.length-1;i++){n[a[i].id]=a[i+1].id;p[a[i+1].id]=a[i].id;}}return {n,p};}
/** @param {any} [plan] @param {Derleme} [cx] */
function slack(plan,cx){
  const {n}=machNext(plan),LS={},A=cx.A,tas=+A.tasimaSaat||0;
  const arr=Object.values(plan.ops).sort((a,b)=>b.S-a.S);
  for(const o of arr){const j=cx.jobs[o.job],d=o.C-o.S;let ls=(j.due==null?1e9:j.due)-d;
    for(const [sid,ty] of cx.succ[o.id]||[]){const s=plan.ops[sid];if(!s||LS[sid]==null)continue;
      if(ty==='b'||o.fas||s.fas)ls=Math.min(ls,LS[sid]-tas-d);
      else{ls=Math.min(ls,LS[sid]-tas-(o.lot1-o.S));ls=Math.min(ls,LS[sid]+(s.C-s.S)-tas-(s.C-Math.max(s.Su,s.C-(s.C-s.Su)*.25))-d);}}
    const q=n[o.id];if(q&&LS[q]!=null)ls=Math.min(ls,LS[q]-d);
    LS[o.id]=ls;o.sl=ls-o.S;}
}

/* 1379 a: kâr ve katkı payı siparişin bütün adımlarının maliyetini düşer; biten adım (st.bitti) plana girmediği için burada sayılır, yoksa yarı
   bitmiş sipariş tam gelirine karşı kalan maliyetle kârlı görünür. Hangi tezgâhta işlendiği motor verisinde yok: rotadaki ilk tanımlı tezgâh
   (rotanın tercihi; emirde yeri değiştiyse emirdeki), sapmasız süre ve saat ücretiyle; fasonda fiyat × adet, dış kontrol satın alınmaz. Bilinmeyen kalem miss'e yazılır. Dönen: { mc, sc, fc, miss }. */
function bitenAdimMaliyeti(D, bitti, j) {
  const y = { mc: 0, sc: 0, fc: 0, miss: [] }; if (!bitti || !D) return y;
  const u = (D.urunler || []).find(x => x.id === j.urun); if (!u) return y;
  const A = D.ayarlar || {};
  for (const adim of u.rota || []) {
    const o = emirAdimi(j, adim), id = j.id + '.' + o.k; if (!bitti[id]) continue;
    const ad = D.opAdet && D.opAdet[id] != null && isFinite(+D.opAdet[id]) ? +D.opAdet[id] : j.adet;
    if (o.fason) { const f = (D.fasoncular || []).find(x => x.id === o.fason); if (o.fason === FASON_DIS_KONTROL || satinAlinmazHatMi(f)) continue; if (!f || f.fiyat == null) y.miss.push('fason fiyatı'); else y.fc += f.fiyat * ad; continue; }
    const t = (o.tezgahlar || []).find(x => (D.tezgahlar || []).some(m => m.id === x.id)); const m = t && D.tezgahlar.find(x => x.id === t.id);
    if (!m || m.ucret == null) { y.miss.push((m ? m.id : o.k) + ' saat ücreti'); continue; }
    y.mc += ad * (+t.cevrim || 0) / 60 / (m.verim || 1) * m.ucret; y.sc += (+t.ayar || 0) / 60 * (m.ucret + (+A.ayarciUcret || 0));
  }
  return y;
}
/* 4824: işin plandaki öncülü, malzemesi ve serbest bırakmasıyla en erken başlayabileceği an ve bunun nedeni (uyarı metni). */
/** @param {any} plan @param {MotorDurumu} st @param {Derleme} cx @param {any} r @returns {{an:number, neden:string|null}} */
function hazirAni(plan,st,cx,r){
  const o=cx.byId[r.id],j=cx.jobs[r.job];let an=st.now,neden=null;
  const bak=(/** @type {number|null|undefined} */t,/** @type {()=>string} */n)=>{if(t!=null&&t>an+1e-6){an=t;neden=n();}};
  if(!o)return {an,neden};
  if(j)bak(j.rel,()=>`emir ${fmtDT(cx.D,j.rel)} öncesi başlayamıyor (serbest bırakma ya da geri planlama)`);
  const mr=cx.mat.res[r.job],mt=st.w.mat==='sert'&&mr&&mr.op?mr.op[r.id]:null;
  if(mt!=null&&isFinite(mt))bak(mt,()=>`malzemesi ${fmtDT(cx.D,mt)} geliyor`);
  const bk=beklemeAni(st,r.id);bak(bk,()=>`bildirilen beklemesi ${fmtDT(cx.D,bk)} bitiyor`);
  if(!o.program)bak(cx.progRel,()=>`NC programı ${fmtDT(cx.D,cx.progRel)} hazır`);
  for(const [p,t] of o.pr){const q=plan.ops[p];if(!q||!isFinite(q.C))continue;const h=t==='o'&&!q.fas?q.lot1:q.C;
    bak(h,()=>`öncülü ${q.id} ${fmtDT(cx.D,h)} bitiyor${q.pin||q.kilit||q.act?' (kilitli ya da başlamış)':''}`);}
  return {an,neden};
}
/* 4363: elle sıranın (st.sira) tezgâhta görünen sonucu, uyarı olarak. Sıra bozulması: yerinden oynayabilen (kilitsiz, başlamamış,
   dondurulmamış, fason olmayan) iki işten sırada önce gelen sonra başlıyor; listede olmayan emir her sıradakinden sonra sayılır; emir
   başına ilki, nedeniyle. 4818: istasyonda elle sıradaki iş kendi tezgâhında emir sırasından önce gelir; sıra iş düzeyindedir. 4824: arkada hazır iş varken tezgâhın sıradaki işi boş beklemesi de çalışma saatiyle yazılır. */
/** @param {any} plan @param {MotorDurumu} st @param {Derleme} cx @returns {{j: string, id: string, txt: string}[]} */
function siraUyarilari(plan,st,cx){
  const sr=st.sira||{},iy=st.istYer||{},listeli=Object.keys(iy);if(!Object.keys(sr).length&&!listeli.length)return [];
  const IST=1e6,ist=(/** @type {any} */r)=>!!iy[r.id]&&iy[r.id].m===r.m;
  const rk=(/** @type {any} */r)=>ist(r)?iy[r.id].n:Object.hasOwn(sr,r.job)?IST+sr[r.job]:Infinity,oyn=(/** @type {any} */r)=>!r.done&&!r.act&&!r.pin&&!r.kilit&&!r.frz;
  /** @type {Record<string,any[]>} */const byM={};for(const r of Object.values(plan.ops))if(!r.fas&&isFinite(r.S))(byM[r.m]=byM[r.m]||[]).push(r);
  /** @type {{j: string, id: string, txt: string}[]} */const out=[];const goruldu=new Set();
  /** @type {Map<string, {an:number, neden:string|null}>} */const anlar=new Map();
  const hazir=(/** @type {any} */r)=>{let h=anlar.get(r.id);if(!h){h=hazirAni(plan,st,cx,r);anlar.set(r.id,h);}return h;};
  /* Kişi öteki el tezgâhında çalışıyorsa bu tezgâh boş beklemiyordur (4840). */
  const baskaIste=(/** @type {string} */m,/** @type {number} */a,/** @type {number} */z)=>(cx.M[m].kisiTezgahlari||[]).filter((/** @type {string} */x)=>x!==m).flatMap((/** @type {string} */x)=>byM[x]||[])
    .reduce((/** @type {number} */t,/** @type {any} */r)=>r.S<z&&r.C>a?t+workIn(cx.M[m].rw,Math.max(a,r.S),Math.min(z,r.C)):t,0);
  for(const m in byM){const l=byM[m].sort((a,b)=>a.S-b.S),ad=tezgahAdiPlan(cx,m);
    if(!l.some(r=>oyn(r)&&rk(r)!==Infinity))continue;
    let bos=st.now,enBuyuk=-Infinity;/** @type {{a:any,saat:number}[]} */const bekle=[];
    for(let i=0;i<l.length;i++){const a=l[i],onceBos=bos;bos=Math.max(bos,a.C);if(!oyn(a))continue;
      const ra=rk(a),onde=enBuyuk;enBuyuk=Math.max(enBuyuk,ra);if(ra===Infinity)continue;
      const kim=ist(a)?a.id:a.job;
      if(onde>ra&&!goruldu.has(kim)){const b=l.find((x,k)=>k<i&&oyn(x)&&(x.job!==a.job||(ist(a)&&ist(x)))&&rk(x)>ra&&x.S<a.S-1e-6);
        if(b){goruldu.add(kim);const h=hazir(a),on=l.find(x=>x.S>b.S&&x.S<a.S&&(!oyn(x)||rk(x)<ra));
          out.push({j:a.job,id:a.id,txt:`${kim}: ${ist(a)?'istasyonda ':''}elle verilen sırada tutulamadı; ${h.neden&&h.an>b.S+1e-6?h.neden
            :on?`${on.id} işinden önceki boşluğa sığmıyor, ${b.id} sığdı`:`${ad}: kaynak (personel, aparat, ayar) o saatte uygun değil`}`});}}
      if(a.S<=onceBos+1e-6)continue;
      let bas=Infinity;for(let k=i+1;k<l.length;k++){const y=l[k];if(oyn(y)&&rk(y)>ra&&y.why&&y.why.t==='tezgah')bas=Math.min(bas,hazir(y).an);}
      const M=cx.M[m],ilk=Math.max(bas,onceBos),saat=M&&bas<a.S?workIn(M.rw,ilk,a.S)-baskaIste(m,ilk,a.S):0;if(saat>=0.1)bekle.push({a,saat});}
    if(!bekle.length)continue;
    /* Makine başına tek satır: en uzun bekleme, ötekilerin sayısı ve toplamı. */
    bekle.sort((x,y)=>y.saat-x.saat);const {a,saat}=bekle[0],h=hazir(a),kalan=bekle.slice(1).reduce((t,x)=>t+x.saat,0),sa=(/** @type {number} */x)=>`${Math.round(x*10)/10} sa`;
    out.push({j:a.job,id:a.id,txt:`${ad}: elle verilen sıra için ${a.id} işini ${sa(saat)} boş bekliyor${h.neden?`; ${h.neden}`:''}${kalan>0?`; ${bekle.length-1} bekleme daha, toplam ${sa(kalan)}`:''}`});}
  for(const id of listeli){const r=plan.ops[id],o=cx.byId[id];if(!r||!o||r.fas||!oyn(r)||r.m===iy[id].m)continue;
    out.push({j:r.job,id,txt:`${id}: ${tezgahAdiPlan(cx,iy[id].m)} için elle verilen sırası uygulanmadı; ${!istYeri(st,o)?'tezgâh bu adıma artık uygun değil':r.why&&r.why.t==='kilit-oncul'?`orada kilitli ${r.why.r} işine yetişmiyor`:'tezgâhta çalışma saati bulunamadı'}, iş ${tezgahAdiPlan(cx,r.m)} tezgâhında`});}
  return out;
}
const tezgahAdiPlan=(cx,m)=>{const t=(cx.D.tezgahlar||[]).find(x=>String(x.id)===String(m));return String((t&&(t.kod||t.ad))||m);};
/* ---- değerlendirme ---- */
/** @param {any} [plan] @param {MotorDurumu} [st] @param {any} [ref] @param {any} [fast] */
function evaluate(plan,st,ref,fast){
  const cx=plan.cx||compile(st),w=st.w,J={},A=cx.A;
  let Z=0,rev=0,cost=0,pen=0,hold=0,onT=0,late=0,yerN=0,sumT=0,wT=0,suH=0,suN=0,famN=0,Cmax=st.now,chg=0,fas=0,unk=0,warn=[],score=0,wB=0,bufN=0;
  for(const jid in cx.jobs){const j=cx.jobs[jid];let C=-Infinity,mc=0,sc=0,fc=0,miss=[],nOps=0,nIn=0,uE=0;
    for(const o of j.ops){nOps++;const r=plan.ops[o.id];if(!r)continue;nIn++;C=Math.max(C,r.C);
      if(r.ufukDisi>0){uE+=r.ufukDisi;if(!fast)warn.push({t:'ufuk',j:jid,txt:`${jid}: ${o.id} planlama ufkundan sonra bitiyor (${fmtDT(cx.D,r.C)}); ufuk bu emir için uzadı, ufuk sonrasında ${Math.round(r.ufukDisi*10)/10} sa çalışma`});}
      if(r.fas){if(r.cost!=null)fc+=r.cost;else if(!satinAlinmazHatMi(cx.FS[String(r.m).slice(1)]))miss.push('fason fiyatı');if(r.m==='@'+A.fasonTalas)fas++;}
      else{const M=cx.M[r.m];if(M.ucret==null)miss.push(r.m+' saat ücreti');else{mc+=r.run*(1-(M.pay||0))*M.ucret;sc+=r.su*(M.ucret+(+A.ayarciUcret||0));}}
      suH+=r.su;if(r.su>0&&!r.done)suN++;if(r.famHit)famN++;
      /* 3488: elle kilitlenen (kilit) ama başlamamış adım da malzemeden önce başlıyorsa uyarılır; motor kilidi malzemeye göre kaydırmaz */
      if(!fast&&(!r.pin||(r.kilit&&!r.act&&!r.done))){const mr=cx.mat.res[jid],mt=mr&&mr.op?mr.op[o.id]:undefined;if(mt!=null&&r.S<mt-1e-9)warn.push({t:'malzeme',j:jid,txt:isFinite(mt)?`${jid}: malzeme ${fmtDT(cx.D,mt)} geliyor, iş ${fmtDT(cx.D,r.S)} başlıyor`:`${jid}: malzeme eksik (stok ve sipariş yetmiyor), iş ${fmtDT(cx.D,r.S)} başlıyor`});}
      if(!fast&&!o.program&&!r.pin&&r.S<cx.progRel)warn.push({t:'program',j:jid,txt:`${o.id}: NC program hazır değil`});}
    const comp=nIn===nOps;if(!comp)C=Infinity;
    const due=j.due;const T=due==null||!isFinite(C)?(isFinite(C)?0:null):Math.max(0,C-due);const E=due==null||!isFinite(C)?0:Math.min(120,Math.max(0,due-C));
    const pw=isAgirligi(j);
    /* B-2483-10: ceza verisi (günlük ceza ya da oran ile gelir) yoksa geç işin cezası bilinmez (null); zamanında işin cezası 0'dır */
    let p=null;if(T!=null)p=T<=1e-9?0:j.cezaGun!=null?T/24*j.cezaGun*isPayi(j):j.cezaOran!=null&&j.gelir!=null?siparisCezasi(j,T):null;
    {const b=bitenAdimMaliyeti(cx.D,cx.st.bitti,j);mc+=b.mc;sc+=b.sc;fc+=b.fc;miss.push(...b.miss);}
    const mf=cx.mat.res[jid]?cx.mat.res[jid].fiyat:null;if(mf==null&&(j.malzeme||[]).length)miss.push('malzeme fiyatı');
    if(j.gelir==null)miss.push('gelir');
    const h=E*w.mu;
    let kar=null;if(!miss.length&&p!=null)kar=j.gelir-(mf||0)-mc-sc-fc-p-h;
    J[jid]={id:jid,C,T,E,buf:j.buf,dueB:j.dueB,mc,sc,fc,mf,p,h,kar,miss:[...new Set(miss)],comp,...(uE>0?{ufukEksik:uE}:{})};
    /* B-2483-9 (1478): terminsiz sipariş zamanında da geç de sayılmaz; yerleşmemiş sipariş geç değil, ayrı sayılır (yerlesmeyenSip) */
    if(!comp)yerN++;else if(due!=null){if(T<=1e-6)onT++;else late++;}
    if(T!=null){sumT+=T;wT+=T*pw;}
    const B=j.dueB==null||!isFinite(C)?0:Math.max(0,C-j.dueB);wB+=B*pw;if(j.buf>0&&B>1e-6)bufN++;
    if(isFinite(C))Cmax=Math.max(Cmax,C);
    if(kar==null)unk++;else{rev+=j.gelir;pen+=p;hold+=h;}
    cost+=(mf||0)+mc+sc+fc;
  }
  // değişiklik: tezgâhı ya da tezgâhtaki önceki işi değişen, ya da bir vardiyadan (8 sa) fazla kayan işlem; küçük saat kayması iş listesini değiştirmez
  if(ref){const prev=pl=>{const by={},pv={};for(const id in pl.ops){const r=pl.ops[id];if(r.fas||!ref.ops[id]||!plan.ops[id])continue;(by[r.m]=by[r.m]||[]).push(r);}
      for(const m in by){by[m].sort((a,b)=>a.S-b.S);by[m].forEach((r,i)=>pv[r.id]=i?by[m][i-1].id:null);}return pv;};
    const p0=prev(ref),p1=prev(plan);
    for(const id in plan.ops){const r=plan.ops[id],b=ref.ops[id];if(!b||r.pin)continue;if(b.m!==r.m||(!r.fas&&p0[id]!==p1[id])||Math.abs(b.S-r.S)>8)chg++;}}
  let mesaiH=0;for(const e of st.ekMesai||[])mesaiH+=vardiyaNetSaat(cx.D,e.vardiya,e.gun);
  // mesai ücreti girilmemişse ek mesainin bedeli bilinmez (null); amaçtaki TL yalnız bilinen maliyeti toplar
  const mUc=A.mesaiUcret==null||A.mesaiUcret===''||!isFinite(+A.mesaiUcret)?null:+A.mesaiUcret;
  const mesaiTL=!mesaiH?0:mUc==null?null:mesaiH*mUc*mesaiCarpani(cx.D);
  const stab=chg*w.lam;
  /* B-2483-16: açık saati olmayan tezgâhın doluluğu bilinmez (null), 0 değil */
  let idle=0;const util={};
  if(!fast)for(const m in cx.M){const M=cx.M[m];const a=Object.values(plan.ops).filter(r=>r.m===m).sort((x,y)=>x.S-y.S);
    let busy=0;for(const r of a)busy+=workIn(M.rw,Math.max(r.S,st.now),Math.max(r.C,st.now));
    const open=workIn(M.rw,st.now,Math.max(Cmax,st.now+1));util[m]={busy,open,u:open?busy/open:null,n:a.length};
    for(let i=1;i<a.length;i++){const g0=Math.max(a[i-1].C,st.now),g1=a[i].S;if(g1>g0)idle+=workIn(M.rw,g0,g1);}}
  // sıralı amaç (771 a, 831 a): 1 ağırlıklı gecikme, 2 değişiklik, 3 ayar süresi sonra boşta kalma, 4 bilinen TL maliyet
  // tampon ihlali gecikme riskinin ölçüsüdür, gecikmenin hemen ardından gelir. Boşta kalma lex[5]'tir: lex[4] TL'dir ve kancalar onu okur;
  // karşılaştırma sırası LEX_SIRA'dadır. Hızlı değerlendirmede boşta kalma hesaplanmaz; lex[5] boştur ve kıyas onu atlar: aramada hızlı aday
  // tam değerlendirmeyle karşılaştırılır, 0 sayılsaydı gerçek boşluğu olan plan her eşitlikte kötü görünürdü.
  // Bitiş (840 a) boşta kalmadan sonra, TL'den önce son eşitlik ölçütüdür: boşta kalma tezgâh sonundaki süreyi saymaz.
  const tl=cost+(mesaiTL||0);const lex=[wT,wB,chg,suH,tl,fast?null:idle,Cmax];Z=-wT;
  /* 2507 a: kilitli iş saatinde sabittir, öncülünü beklemez; öncül (örtüşmeli bağda ilk partisi) taşımayla kilit saatinden sonra hazırsa
     rota sırası bozulur, uyarılır */
  if(!fast){const tas=+A.tasimaSaat||0;for(const r of Object.values(plan.ops)){if(!r.kilit||!r.why||(r.why.t!=='kilit'&&r.why.t!=='kilit-kaydi'))continue;const o=cx.byId[r.id];if(!o)continue;
    for(const [pid,ty] of o.pr){const q=plan.ops[pid];const t=!q||!isFinite(q.C)?null:(ty==='o'&&!q.fas?q.lot1:q.C)+(q.fas?0:tas);
      if(t==null||dkSayi(t)>dkSayi(r.S))warn.push({t:'kilit',j:r.job,id:r.id,oncul:pid,txt:t==null?`${r.id}: kilitli iş ${fmtDT(cx.D,r.S)} başlıyor; öncülü ${pid} planda yerleşmedi, rota sırası bozuluyor`:`${r.id}: kilitli iş ${fmtDT(cx.D,r.S)} başlıyor; öncülü ${pid} ${fmtDT(cx.D,t)} hazır, rota sırası bozuluyor`});}}}
  /* 3538 b: kilidi süren işin arkasına kayan iş söylenir; eski saat kilidin kayıttaki saatidir */
  for(const r of Object.values(plan.ops))if(r.why&&r.why.t==='kilit-kaydi')warn.push({t:'kilit',j:r.job,id:r.id,txt:`${r.id}: tezgâhta süren ${r.why.r} uzadı; kilit ${fmtDT(cx.D,r.why.o)} yerine ${fmtDT(cx.D,r.S)} saatine kaydı`});
  /* 3601: kilit saati kaynağın çalışmadığı bir ana düştüyse iş ilk açık ana kaydı; kilit kaydı değişmez, plandaki yer değişir */
  for(const r of Object.values(plan.ops)){const k=r.kilit&&cx.kilitKaymalari&&cx.kilitKaymalari.get(r.id);if(k&&Math.abs(k.yeni-r.S)<1e-6)warn.push({t:'kilit',j:r.job,id:r.id,txt:`${r.id}: kilit saati ${fmtDT(cx.D,k.eski)} kaynağın çalışma saati dışında; iş ${fmtDT(cx.D,r.S)} saatine yerleşti`});}
  for(const r of Object.values(plan.ops))if(r.kilit&&r.downHit)warn.push({t:'kilit',j:r.job,txt:`${r.id}: kilitli saatte tezgâhta arıza ya da bakım var; iş ${fmtDT(cx.D,r.S)} kilidinde başlıyor, arıza süresince duruyor`});
  /* 1459 a: stoku bilinmeyen malzeme dağıtımda 0 sayılır; plana gerçekten girdiyse söylenir */
  if(!fast)for(const m of cx.D.malzemeler||[])if(m.stok==null&&cx.mat.summ[m.kod])warn.push({t:'malzeme',txt:`${m.kod}: stok bilinmiyor; 0 sayıldı`});
  if(!fast)for(const jid in cx.jobs)if(cx.jobs[jid].geriSigmadi)warn.push({t:'geri',j:jid,txt:`${jid}: teslimden geriye sığmadı; en geç başlama ${cx.jobs[jid].enGec==null?'takvimden önce':fmtDT(cx.D,cx.jobs[jid].enGec)}, emir ileri planlandı`});
  if(!fast)for(const jid in cx.jobs)if(cx.jobs[jid].geriAtlandi)warn.push({t:'geri',j:jid,txt:`${jid}: ${cx.jobs[jid].geriAtlandi==='donuk'?'dondurulmuş bölgede adımı':'başlamış ya da kilitli adımı'} olduğu için geriye planlanmadı`});
  if(!fast)for(const x of siraUyarilari(plan,st,cx))warn.push({t:'sira',...x});
  for(const id of st.beklemeKilit||[])warn.push({t:'bekleme',j:id.split('.')[0],id,txt:`${id}: bildirilen bekleme kilitli saatten sonra bitiyor; kilit uygulanmadı, iş beklemeden sonraya yerleşti`});
  if(st.ayarciYok)warn.push({t:'Ayarcı',txt:'Vardiyası olan ayarcı yok; ayarcı sınırı uygulanmadı. Ayarcılara vardiya verince sınır yeniden uygulanır.'});
  for(const id of plan.fail||[])warn.push({t:'plan',j:id.split('.')[0],id,txt:`${id} planlanamadı: ${failNedenMetni((plan.failNeden||{})[id])}`});
  /* 3199: ikincil kaynağın aşımı (İzle kaynakta plan sınırlamaz; Sert kaynakta kilitli ya da başlamış iş aşabilir) ve takım değişimi uyarıdır */
  if(!fast&&cx.IK&&Object.keys(cx.IK).length){const use={};
    for(const r of Object.values(plan.ops)){if(r.fas||r.done)continue;const M=cx.M[r.m],o=cx.byId[r.id];if(!M||!o)continue;const l=ikSec(cx,o,M);if(!l)continue;
      for(const [id,n,isl] of l){const U=use[id]||(use[id]=new Float32Array(NS));for(let k=k0(isl?r.Su:r.S),son=k1(r.C);k<son;k++)U[k]+=n;}}
    for(const id in use){const K=cx.IK[id],U=use[id];let k=-1;for(let i=0;i<NS;i++)if(U[i]>K.cap[i]+1e-6){k=i;break;}
      if(k>=0)warn.push({t:'ikincil',kaynak:id,txt:`${K.kod||K.kart}: ${fmtDT(cx.D,k*SL)} kapasite aşılıyor (${U[k]} / ${K.cap[k]})${K.kisit==='izle'?'; İzle: plan sınırlamadı':''}`});}
    for(const r of Object.values(plan.ops))for(const t of r.takim||[])if(t.n>0){const K=cx.IK[t.id];if(!K)continue;
      warn.push({t:'takim',j:r.job,id:r.id,kaynak:t.id,txt:`${K.kod||K.kart} ömrü ${r.id} işine yetmiyor; ${fmtDT(cx.D,t.at)} ${t.dk} dk değişim eklendi, hazırlıkta "Takım hazırla"`});}}
  return {Z,lex,tl,wB,bufN,J,rev,cost,pen,hold,onT,late,yerlesmeyenSip:yerN,n:Object.keys(cx.jobs).length,sumT,wT,suH,suN,famN,Cmax,chg,stab,idle,fas,unk,warn,mesaiH,mesaiTL,util,score,amac:w.amac};
}

/* B-2483-72: plan.failNeden kodu; aday: işi yapabilecek tezgâh ya da fasoncu yok; oncul: öncülü yerleşmedi;
   cikarildi (5388): emri planlamacı plandan çıkardı;
   ayarci (4301): aday tezgâhların hiçbirinin açık saatlerinde ayarcı yok; zaman: aday var ama ufuk içinde vardiya, kaynak ya da malzeme yeri
   bulunamadı (eski plan kaydında neden yoksa da bu yazılır) */
function failNedenMetni(n){if(n&&n.kod==='aday')return 'işi yapabilecek tezgâh ya da fasoncu yok';
  if(n&&n.kod==='cikarildi')return 'emir plandan çıkarıldı';
  if(n&&n.kod==='ayarci')return 'bu istasyonun açık saatlerinde ayarcı yok';
  if(n&&n.kod==='oncul')return `öncülü ${n.oncul} yerleşmedi`;return 'ufuk içinde tezgâh, vardiya, kaynak ya da malzeme yeri yok';}

const LEX_EPS=[.5,.5,0,.25,1,.25,.1];
const LEX_SIRA=[0,1,2,3,5,6,4];
const LEX_AD=['ağırlıklı gecikme','tampon ihlali','değişiklik sayısı','ayar süresi','bilinen maliyet','boşta kalma','bitiş'];
function cmpEv(a,b){for(const i of LEX_SIRA){if(a.lex[i]==null||b.lex[i]==null)continue;const d=b.lex[i]-a.lex[i];if(Math.abs(d)>LEX_EPS[i])return d>0?1:-1;}return 0;}
function lexWhy(a,b){for(const i of LEX_SIRA){if(a.lex[i]==null||b.lex[i]==null)continue;const d=b.lex[i]-a.lex[i];if(Math.abs(d)>LEX_EPS[i])return i;}return -1;}
/* ---- alt sınır: kapasite yokken en erken bitiş (takvim, taşıma, fason çıkış günleri ve süresiyle) ---- */
// alt sınırda ayar en kısa hâliyle sayılır: aile eşleşmesi ya da ayar matrisi ayarı kısaltabilir
/** @param {any} [o] @param {any} [c] @param {Derleme} [cx] */
function suMin(o,c,cx){let su=c.su;if(o.aile){su=Math.min(su,c.su*cx.st.w.famK);for(const e of cx.D.ayarMatrisi||[])if(e.ye===o.aile)su=Math.min(su,(+e.dk)/60);}return su;}
/** @param {MotorDurumu} [st] @param {Derleme} [cx] */
function lowerBound(st,cx){
  cx=cx||compile(st);const LB={},tas=+cx.A.tasimaSaat||0;const done={};
  const order=[];const vis={};const visit=o=>{if(vis[o.id])return;vis[o.id]=1;for(const [p] of o.pr)visit(cx.byId[p]);order.push(o);};cx.ops.forEach(visit);
  const g=st.gercek||{};
  for(const o of order){let s=Math.max(st.now,beklemeAni(st,o.id));const j=cx.jobs[o.job];if(j.rel!=null)s=Math.max(s,j.rel);if(!o.program)s=Math.max(s,cx.progRel);
    for(const [p,t] of o.pr){const q=done[p];if(q==null){s=Infinity;break;}s=Math.max(s,q.f+(t==='o'?-(q.f-q.l1):0)+(cx.byId[p].c.some(c=>c.fas)?0:tas));}
    let best=Infinity,l1=Infinity;
    const kr=!(g[o.id]&&g[o.id].S!=null)&&kilitYeri(o,st.locks&&st.locks[o.id],cx);
    if(g[o.id]&&g[o.id].C!=null){best=g[o.id].C;l1=best;}
    else if(kr){best=kr.C;l1=kr.lot1;}
    else if(g[o.id]&&g[o.id].S!=null){const a=g[o.id],c=o.c.find(x=>x.m===a.m)||o.c.find(x=>!x.fas);const M=c&&cx.M[c.m];
      // başlamış işlemin yalnız kalan süresi sayılır
      if(M){const kb=kalanBitis(M,a);if(kb!=null)best=kb;else{const rem=Math.max(0,c.run-workIn(M.rw,a.S,st.now));best=adv(M.rw,st.now,rem);}l1=best;}else{best=st.now;l1=best;}}
    else for(const c of o.c){if(c.fas){const f=cx.FS[c.m.slice(1)];if(f){const v=fasonEarliest(cx,f,s,c);if(v<best){best=v;l1=v;}}continue;}
      const M=cx.M[c.m],sm=suMin(o,c,cx);const a=openAt(sm>0?M.sw:M.rw,s);const su=adv(M.sw,a,sm);const e=adv(M.rw,su,c.run);if(e<best){best=e;l1=adv(M.rw,su,Math.min(c.run,ilkRun(o,c,cx)));}}
    done[o.id]={f:best,l1};const jl=LB[o.job]||0;LB[o.job]=Math.max(jl,best);}
  let wT=0;for(const jid in cx.jobs){const j=cx.jobs[jid];if(j.due!=null&&isFinite(LB[jid]))wT+=Math.max(0,LB[jid]-j.due)*isAgirligi(j);}
  return {C:LB,wT};
}

/* ---- Monte Carlo: sıra sabit, süreler ve arızalar rastgele ---- */
/** @param {MotorDurumu} [st] @param {any} [plan] @param {any} [N] @param {any} [sigma] @param {any} [ariza] @param {any} [seed] */
function monteCarlo(st,plan,N,sigma,ariza,seed=11){
  const R=rng(seed),res={},jobs=Object.keys(plan.cx.jobs);jobs.forEach(j=>res[j]={on:0,C:[],mal:0});
  const t0=Date.now();
  for(let i=0;i<N;i++){
    const s2=clone({...st,plan:undefined});s2.sapma={...(st.sapma||{})};s2.w={...s2.w,tampon:false};
    for(const id in plan.ops){if(plan.ops[id].pin)continue;const f=Math.exp(sigma*R.n()-sigma*sigma/2);s2.sapma[id]=(s2.sapma[id]||1)*f;}
    s2.tedSapma={};for(const t of st.D.tedarikciler||[])if(+t.sapmaGun>0)s2.tedSapma[t.id]=+t.sapmaGun*24*R.n();
    if(ariza){s2.down=(s2.down||[]).slice();for(const m of st.D.tezgahlar){if(!m.arizaGun)continue;
      let t=st.now;for(let k=0;k<20;k++){t+=-Math.log(1-R.u())*m.arizaGun*24;if(t>st.now+21*24)break;const dur=Math.max(1,-Math.log(1-R.u())*(m.onarimSaat||4));s2.down.push({id:'mc'+i+m.id+k,m:m.id,from:t,to:t+dur});}}}
    const base={...plan,downIds:(s2.down||[]).map(d=>d.id)};
    const p=schedule(s2,'sabit-mc',base,{noSlack:true,noFreeze:true});
    const e=evaluate(p,s2,null);
    const mw=new Set(e.warn.filter(w=>w.t==='malzeme').map(w=>w.j));
    for(const j of jobs){const x=e.J[j];if(x.T!=null&&x.T<=1e-6&&x.comp)res[j].on++;res[j].C.push(x.C);if(mw.has(j))res[j].mal++;}
  }
  const out={};for(const j of jobs){const c=res[j].C.filter(isFinite).sort((a,b)=>a-b);out[j]={p:res[j].on/N,pMal:res[j].mal/N,p50:c[Math.floor(c.length*.5)],p90:c[Math.floor(c.length*.9)]};}
  return {jobs:out,ms:Date.now()-t0,N};
}

/* ---- yerel arama: öncül çekmeli boşluk doldurma ve gürültülü yeniden kurma ---- */
/** @param {Derleme} [cx] @param {any} [plan] @param {any} [id] @param {any} [acc] */
function ancestors(cx,plan,id,acc){for(const [p] of cx.byId[id].pr){const r=plan.ops[p];if(r&&!r.pin&&!acc[p]){acc[p]=1;ancestors(cx,plan,p,acc);}}return acc;}
/** @param {MotorDurumu} [st] @param {any} [base] @param {any} [opt] @param {any} [budgetMs] @param {any} [alts] */
function fill(st,base,opt,budgetMs,alts){
  const t0=Date.now();const cx=compile(st);
  let bo={},plan=null,E=null;const log=[];let tries=0;
  for(const o of [opt,...(alts||[])]){const p=schedule(st,'dagit',base,{...o,cx}),e=evaluate(p,st,base);if(!E||cmpEv(e,E)>0){E=e;plan=p;opt=o;}}
  for(let round=0;round<8&&Date.now()-t0<budgetMs;round++){
    const gaps=[];
    for(const m in cx.M){const M=cx.M[m];const a=Object.values(plan.ops).filter(r=>r.m===m).sort((x,y)=>x.S-y.S);
      for(let i=1;i<a.length;i++){const g0=Math.max(a[i-1].C,st.now),g1=a[i].S;const len=g1>g0?workIn(M.rw,g0,g1):0;
        if(len>=1)gaps.push({m,g0,g1,len,later:a.slice(i,i+3).filter(r=>!r.pin)});}}
    gaps.sort((a,b)=>b.len-a.len);
    let best=null;
    for(const g of gaps.slice(0,8)){if(Date.now()-t0>budgetMs)break;for(const q of g.later){if(bo[q.id])continue;
      const set=ancestors(cx,plan,q.id,{[q.id]:1});const bo2={...bo,...set};tries++;
      const p2=schedule(st,'dagit',base,{...opt,cx,boostOps:bo2});const e2=evaluate(p2,st,base);
      if(cmpEv(e2,E)>0&&(!best||cmpEv(e2,best.e)>0))best={e:e2,plan:p2,bo:bo2,g,q:q.id,pre:Object.keys(set).filter(x=>x!==q.id&&plan.ops[x]&&plan.ops[x].m!==g.m)};}}
    if(!best)break;log.push({m:best.g.m,g0:best.g.g0,q:best.q,pre:best.pre,by:lexWhy(best.e,E),dW:E.wT-best.e.wT,dSu:E.suH-best.e.suH,dTL:E.tl-best.e.tl});bo=best.bo;plan=best.plan;E=best.e;}
  return {plan,log,tries,ms:Date.now()-t0};
}
/** @param {MotorDurumu} [st] @param {any} [base] @param {any} [opt] @param {any} [budgetMs] */
function improve(st,base,opt,budgetMs){
  const t0=Date.now();const cx=compile(st);let best=schedule(st,'dagit',base,{...opt,cx}),be=evaluate(best,st,base);const e0=be,curve=[be.wT];let it=0,seed=101;
  while(Date.now()-t0<budgetMs){it++;const p=schedule(st,'dagit',base,{...opt,cx,noise:.35,seed:seed++});const e=evaluate(p,st,base);if(cmpEv(e,be)>0){be=e;best=p;}curve.push(be.wT);}
  return {plan:best,it,e0,e:be,ms:Date.now()-t0,curve};
}

/* ---- dereceler ---- */
function degree(plan,id,memo={}){if(id in memo)return memo[id];memo[id]=null;const r=plan.ops[id];if(!r||r.pin)return null;const w=r.why||{};let d=null;
  if(w.t==='ariza'||r.downHit)d=1;
  else if((w.t==='rota'||w.t==='tezgah')&&w.r&&plan.ops[w.r]){const q=degree(plan,w.r,memo);if(q!=null)d=q+(plan.ops[w.r].m!==r.m?1:0);}
  return memo[id]=d;}

/* ---- olaylar ---- */
function urunMalzeme(D,urun){const j=D.siparisler.find(x=>x.urun===urun&&(x.malzeme||[]).length);return j?clone(j.malzeme):[];}
/* siparişin n adetlik parçası: gelir ve adet payı oranlı; termin, öncelik ve ceza siparişindir */
function siparisParcasi(s,id,n){return {...clone(s),id,adet:n,gelir:s.gelir==null?null:Math.round(s.gelir*n/s.adet),pay:isPayi(s)*n/s.adet,malzeme:(s.malzeme||[]).map(x=>({...x}))};}
/** @param {MotorDurumu} [st] @param {any} [ev] */
function applyEvent(st,ev){
  const D=st.D;st.seq=(st.seq||0)+1;
  if(ev.tip==='ariza'){const from=ev.bas!=null?(typeof ev.bas==='number'?ev.bas:parseT(D,ev.bas)):st.now;const to=from+(+ev.saat||8);
    st.down.push({id:'d'+st.seq,m:ev.m,from,to,neden:ev.neden||'arıza'});return {label:`${ev.m} duruşu ${fmtDT(D,from)} - ${fmtDT(D,to)}`,fasonM:ev.m,kind:'ariza',m:ev.m,from,to};}
  if(ev.tip==='acil'){let n=901;while(D.siparisler.some(j=>j.id==='SP-'+n))n++;const id='SP-'+n;const u=D.urunler.find(x=>x.id===ev.urun);
    D.siparisler.push({id,ad:(u?u.ad:ev.urun)+' (acil)',urun:ev.urun,adet:+ev.adet,termin:ev.termin,oncelik:+ev.oncelik||1,gelir:ev.gelir==null||ev.gelir===''?null:+ev.gelir,cezaGun:ev.cezaGun==null||ev.cezaGun===''?null:+ev.cezaGun,serbest:null,malzeme:urunMalzeme(D,ev.urun)});
    return {label:`Acil sipariş ${id}: ${ev.adet} adet ${u?u.ad:''}, termin ${ev.termin}`,kind:'acil',jobs:[id]};}
  if(ev.tip==='malzeme'){st.saGecik=st.saGecik||{};st.saGecik[ev.kod]=(st.saGecik[ev.kod]||0)+(+ev.gun)*24;return {label:`${ev.kod} satın alması ${ev.gun} gün gecikti`,kind:'malzeme',kod:ev.kod};}
  if(ev.tip==='eksik'){const gun=typeof ev.gun==='number'?ev.gun:Math.floor(parseT(D,ev.gun)/24);st.eksik.push({gun,vardiya:ev.vardiya,grup:ev.grup,n:+ev.n});
    return {label:`${fmtDT(D,gun*24).slice(0,9)} ${ev.vardiya}: ${ev.n} ${ev.grup==='ayar'?'ayarcı':ev.grup+' personeli'} eksik`,kind:'eksik',gun,vardiya:ev.vardiya,grup:ev.grup};}
  if(ev.tip==='sure'){st.sapma=st.sapma||{};let n=0;
    /* 5528: eski revizyondan açılmış emirde olay aynı operasyonun adımınadır; operasyon o rotada yoksa emre dokunmaz */
    const kOf=new Map(D.urunler.flatMap(u=>{const k=u.id===ev.urun?ev.k:u.asil===ev.urun?((u.rota||[]).find(o=>o.asilK===ev.k)||{}).k:null;return k==null?[]:[[u.id,k]];}));
    for(const j of D.siparisler)if(kOf.has(j.urun)){const id=j.id+'.'+kOf.get(j.urun);if(!(st.plan&&st.plan.ops[id]&&st.plan.ops[id].S<st.now)){st.sapma[id]=+ev.oran;n++;}}
    return {label:`${ev.urun} ${ev.k} süresi ×${ev.oran} (${n} sipariş)`,kind:'sure'};}
  if(ev.tip==='sureOp'){st.sapma=st.sapma||{};st.sapma[ev.id]=+ev.oran;return {label:`${ev.id} süresi ×${ev.oran}`,kind:'sure',jobs:[ev.id.split('.').slice(0,-1).join('.')]};}
  /* 4381 a: dönüş süresi adımındır; olay firmanın her dönüşüne gecikme ekler (ekGun). Firma kaydı yerinde değişmez: olay her kurulumda yeniden uygulanır */
  if(ev.tip==='fason'){if(D.fasoncular.some(x=>x.id===ev.f))D.fasoncular=D.fasoncular.map(x=>x.id===ev.f?{...x,ekGun:(+x.ekGun||0)+(+ev.gun)}:x);return {label:`${ev.f} teslim süresi +${ev.gun} gün`,kind:'fason',f:ev.f};}
  if(ev.tip==='mesai'){st.ekMesai.push({m:ev.m,gun:ev.gun,vardiya:ev.vardiya});return {label:`${ev.m} fazla mesai`,kind:'mesai'};}
  return {label:'?'};
}
function jobOf(id){return id.slice(0,id.lastIndexOf('.'));}
/** @param {any} [base] @param {any} [info] @param {MotorDurumu} [st] */
function hitJobs(base,info,st){const h=new Set(info.jobs||[]);
  if(info.kind==='ariza')for(const r of Object.values(base.ops))if(r.m===info.m&&r.S<info.to&&r.C>info.from)h.add(r.job);
  if(info.kind==='malzeme')for(const j of st.D.siparisler)if((j.malzeme||[]).some(x=>x.kod===info.kod))h.add(j.id);
  if(info.kind==='fason')for(const r of Object.values(base.ops))if(r.m==='@'+info.f&&!r.pin)h.add(r.job);
  if(info.kind==='sure')for(const id in st.sapma||{})h.add(jobOf(id));
  if(info.kind==='eksik'){const D=st.D,v=gunDuzeni(D,info.gun).vardiyalar.find(x=>x.id===info.vardiya);if(v){const a=info.gun*24+hm(v.bas);let b=info.gun*24+hm(v.bit);if(b<=a)b+=24;
    const g=new Set(D.tezgahlar.filter(m=>info.grup==='ayar'||m.grup===info.grup).map(m=>m.id));
    const ayarsiz=new Set();for(const j of D.siparisler){const u=D.urunler.find(x=>x.id===j.urun);for(const o of (u&&u.rota)||[])if(o.ayarci===false)ayarsiz.add(j.id+'.'+o.k);}
    for(const r of Object.values(base.ops))if(!r.fas&&g.has(r.m)&&(info.grup==='ayar'?r.su>0&&!ayarsiz.has(r.id)&&r.S<b&&r.Su>a:r.S<b&&r.C>a))h.add(r.job);}}
  return h;}
/** @param {MotorDurumu} [st] @param {any} [plan] */
function autoK(st,plan){const cx=plan.cx||compile(st);const ds=Object.values(cx.jobs).map(j=>j.due).filter(x=>x!=null);if(!ds.length)return null;
  let C=st.now;for(const r of Object.values(plan.ops))C=Math.max(C,r.C);const Ch=Math.max(1,C-st.now);
  let ps=0,ss=0,n=0;for(const o of cx.ops){const c=o.c.find(x=>!x.fas);if(c){ps+=c.run+c.su;ss+=c.su;n++;}}
  const dbar=ds.reduce((a,b)=>a+b,0)/ds.length-st.now;const tau=Math.max(0,Math.min(1,1-dbar/Ch));const R=Math.max(0,(Math.max(...ds)-Math.min(...ds))/Ch);const eta=n?ss/Math.max(1e-6,ps-ss):.1;
  const k1=R<=.5?4.5+R:6-2*R;const k2=Math.max(.1,tau/(2*Math.sqrt(Math.max(1e-6,eta))));return {tau,R,eta,k1,k2};}
/** @param {MotorDurumu} [st] @param {any} [base] @param {any} [ev] @param {any} [opts] */
function propose(st,base,ev,opts={}){
  const t0=Date.now();
  const mk=()=>{const c={...clone({...st,plan:undefined}),plan:base};return c;};
  const cand=mk();const info=Array.isArray(ev)?ev.map(e=>applyEvent(cand,e)):[applyEvent(cand,ev)];
  const hitAll=new Set();for(const x of info)for(const j of hitJobs(base,x,cand))hitAll.add(j);const label=info.map(x=>x.label).join('; ');
  const fasonM=info.find(x=>x.fasonM)?info.find(x=>x.fasonM).fasonM:null;
  const cx=compile(cand);const list=[];
  list.push({id:'bekle',ad:'Bekle (sağa kaydır)',ac:'Tezgâh ve sıra korunur, saatler kayar. Saf yayılım.',plan:schedule(cand,'sabit',base,{cx})});
  list.push({id:'yeniden',ad:'Yeniden yerleştir',ac:'Dondurulmuş bölge dışındaki işler kurala göre yeniden dağılır; değişiklik λ ile cezalanır.',plan:schedule(cand,'dagit',base,{cx})});
  if(fasonM)list.push({id:'fason',ad:'Yeniden yerleştir ve fason',ac:`${fasonM} işlerinden fasona uygun olanlar dışarı verilebilir.`,plan:schedule(cand,'dagit',base,{cx,fasonM})});
  const f=fill(cand,base,{},opts.budget||st.w.l2Ms||1500,fasonM?[{fasonM}]:[]);
  list.push({id:'doldur',ad:'Yeniden yerleştir ve boşluk doldur',ac:'Boş kalacak tezgâhtaki sonraki iş, öncülleriyle birlikte öne çekilir; yalnız Z\'yi artıranlar kabul edilir.',plan:f.plan,log:f.log});
  // fazla mesai: gecikmeli işlerin geç biten işlemlerinin tezgâhına, o günün gecesi ya da ertesi tatil gününün sabahı
  const B=list.reduce((a,x)=>cmpEv(evaluate(x.plan,cand,base),evaluate(a.plan,cand,base))>0?x:a).plan;const ev0=evaluate(B,cand,base);const cnt={},days={};
  for(const r of Object.values(B.ops)){if(r.fas||r.pin)continue;const x=ev0.J[r.job];if(!x||!(x.T>0)||!(r.sl<0))continue;
    const pw=isAgirligi(cx.jobs[r.job]);cnt[r.m]=(cnt[r.m]||0)+Math.min(x.T,r.C-r.S)*pw;(days[r.m]=days[r.m]||new Set()).add(Math.floor(Math.max(r.S,cand.now)/24));}
  const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,2).map(x=>x[0]);
  // haftalık bütçe: kabul edilmiş ek vardiyalar dahil, haftada en çok mesaiHafta saat; bütçe 0 sınırsızdır (525 3 a)
  const vH=(id,gun)=>vardiyaNetSaat(cand.D,id,gun);
  const butH=+st.w.mesaiHafta||0,wk={};for(const e of cand.ekMesai||[]){const k=haftaNo(cand.D,e.gun);wk[k]=(wk[k]||0)+vH(e.vardiya,e.gun);}
  const fits=(gun,vid)=>{if(butH<=0)return true;const k=haftaNo(cand.D,gun);if((wk[k]||0)+vH(vid,gun)>butH+1e-9)return false;wk[k]=(wk[k]||0)+vH(vid,gun);return true;};
  if(top.length&&cand.D.vardiyalar.some(v=>v.id==='V3')){const c2=clone({...cand,plan:undefined});c2.plan=base;const added=[];
    const ilk=d=>gunDuzeni(cand.D,d).vardiyalar[0]?.id;
    for(const m of top){let n=0;for(const d of [...days[m]].sort((a,b)=>a-b)){if(n>=4)break;
      const own=(tezgahDuzeni(cx.days[Math.min(d,HDAYS-1)].dn,cx.M[m]).vardiyalar||[]);const ok=x=>!own.length||own.includes(x);
      if(d<UFUK&&cx.days[d].vard.length&&!cx.days[d].vard.includes('V3')&&ok('V3')&&fits(d,'V3')){c2.ekMesai.push({m,gun:d,vardiya:'V3'});added.push(m+' '+fmtDT(cand.D,d*24).slice(0,9)+' gece');n++;}
      const e=d+1,v1=ilk(e);if(e<UFUK&&v1!=null&&!cx.days[e].vard.length&&fits(e,v1)){c2.ekMesai.push({m,gun:e,vardiya:v1});added.push(m+' '+fmtDT(cand.D,e*24).slice(0,9)+' sabah');n++;}}}
    if(added.length){const p=fill(c2,base,{},Math.min(800,opts.budget||800),fasonM?[{fasonM}]:[]).plan;
    list.push({id:'mesai',ad:'Fazla mesai ve boşluk doldur',ac:`${added.join(', ')} ek vardiya (${cand.D.ayarlar.mesaiUcret==null||cand.D.ayarlar.mesaiUcret===''?'mesai ücreti girilmemiş':cand.D.ayarlar.mesaiUcret+' TL/sa'}); sonra boşluk doldurulur.`,plan:p,st:c2,mesai:added});}}
  list.forEach(x=>{x.st=x.st||cand;x.ev=evaluate(x.plan,x.st,base);});
  // değişiklik bütçesi: her bütçe için o sınırın içinde kalan en iyi plan, parça parça yeniden kurmayla aranır
  const pool=list.slice(),butce=[];
  if(!opts.noButce&&pool.length){const ms=opts.lnsMs!=null?opts.lnsMs:(+st.w.lnsMs||1000);
    const top=pool.reduce((a,b)=>cmpEv(b.ev,a.ev)>0?b:a);const S0=top.st;
    const Li=lns(S0,top.plan,base,{ms:ms*.2,seed:7});let prev={plan:Li.plan,e:Li.e,from:top};
    const mk=(k,plan,from,extra)=>{const nm=k===Infinity?'Sınırsız değişiklik':`En çok ${k} değişiklik`;
      list.push({id:'b'+k,ad:nm,butce:k,from:from.ad,ac:`"${from.ad}" seçeneğinden başlanır; ${extra}`,plan,st:from.st,mesai:from.mesai});const x=list[list.length-1];x.ev=evaluate(x.plan,x.st,base);butce.push(x);return x;};
    mk(Infinity,Li.plan,top,'gecikmiş siparişler ve tezgâh sıraları parça parça yeniden kurulur.');
    // sıkı bütçeler geniş bütçenin sonucundan başlar, kazancı en az olan siparişlerin değişiklikleri geri alınır
    for(const k of [15,5]){let cand=null;
      const fit=pool.filter(x=>x.ev.chg<=k);const fb=fit.length?fit.reduce((a,b)=>cmpEv(b.ev,a.ev)>0?b:a):null;
      if(prev.e.chg>k){const lo=pool.reduce((a,b)=>b.ev.chg<a.ev.chg||(b.ev.chg===a.ev.chg&&cmpEv(b.ev,a.ev)>0)?b:a);
        if(lo.ev.chg<=k){const r=forwardTo(lo.st,lo.plan,prev.plan,base,k,ms*.3);const L=lns(lo.st,r.plan,base,{ms:ms*.1,maxChg:k,seed:k});cand={plan:L.plan,e:L.e,from:lo,lo};}}
      else cand=prev;
      if(fb&&(!cand||cmpEv(evaluate(fb.plan,fb.st,base),cand.e)>0))cand={plan:fb.plan,e:fb.ev,from:fb};
      if(!cand){const mn=pool.reduce((a,b)=>b.ev.chg<a.ev.chg||(b.ev.chg===a.ev.chg&&cmpEv(b.ev,a.ev)>0)?b:a);cand={plan:mn.plan,e:mn.ev,from:mn};}
      mk(k,cand.plan,cand.from,cand.lo?`"${cand.lo.ad}" planına, en iyi planın değişiklik başına en çok kazandıran siparişlerin yeni yerleşimi tek tek eklenir; ${k} değişiklikte durulur.`:'bu seçenek zaten sınırın içinde.');prev=cand;}
    butce.reverse();}
  // aynı sonucu veren seçenek listeden çıkar: planlamacıya fark yaratmayan seçim sunulmaz
  for(let i=list.length-1;i>0;i--){const a=list[i];if(a.butce!=null)continue;const same=list.slice(0,i).find(b=>cmpEv(a.ev,b.ev)===0&&b.ev.chg===a.ev.chg);
    if(same){same.ayni=(same.ayni||[]).concat(a.ad);list.splice(i,1);}}
  const before=evaluate(base,st,null);
  let best=0;list.forEach((x,i)=>{if(cmpEv(x.ev,list[best].ev)>0)best=i;});
  // önerilenin ikinciye karşı hangi ölçütte öne geçtiği
  let runner=null;list.forEach((x,i)=>{if(i!==best&&(runner==null||cmpEv(x.ev,list[runner].ev)>0))runner=i;});
  const robust={by:runner==null?-1:lexWhy(list[best].ev,list[runner].ev),runner};
  return {label,cand,list,best,sel:best,before,hit:hitAll,robust,butce:butce.map(x=>list.indexOf(x)),ms:Date.now()-t0,info};
}

/* ---- işlem başına kapasitesiz en erken başlama (parça parça yeniden kurmada hedef) ---- */
/** @param {MotorDurumu} [st] @param {Derleme} [cx] */
function lbHeadsTails(st,cx){
  const tas=+cx.A.tasimaSaat||0,g=st.gercek||{};
  const order=[];const vis={};const visit=o=>{if(vis[o.id])return;vis[o.id]=1;for(const [p] of o.pr)visit(cx.byId[p]);order.push(o);};cx.ops.forEach(visit);
  const head={},fin={},l1={},pmin={},lastLot={};
  for(const o of order){const ms=o.c.filter(c=>!c.fas);
    pmin[o.id]=ms.length&&!o.c.some(c=>c.fas)?Math.min(...ms.map(c=>c.run)):0;
    lastLot[o.id]=ms.length&&!o.c.some(c=>c.fas)?Math.min(...ms.map(c=>Math.min(c.run,c.tbRun))):0;
    let s=Math.max(st.now,beklemeAni(st,o.id));const j=cx.jobs[o.job];if(j.rel!=null)s=Math.max(s,j.rel);if(!o.program)s=Math.max(s,cx.progRel);
    for(const [p,t] of o.pr){if(fin[p]==null||!isFinite(fin[p])){s=Infinity;break;}const pf=cx.byId[p].c.some(c=>c.fas);s=Math.max(s,(t==='o'&&cx.byId[p].c.some(c=>!c.fas)?l1[p]:fin[p])+(pf?0:tas));}
    head[o.id]=s;
    let best=Infinity,b1=Infinity;
    const kr=!(g[o.id]&&g[o.id].S!=null)&&kilitYeri(o,st.locks&&st.locks[o.id],cx);
    if(g[o.id]&&g[o.id].C!=null){best=b1=g[o.id].C;}
    else if(kr){best=kr.C;b1=kr.lot1;}
    else if(g[o.id]&&g[o.id].S!=null){const a=g[o.id],c=o.c.find(x=>x.m===a.m)||o.c.find(x=>!x.fas);const M=c&&cx.M[c.m];
      if(M){const kb=kalanBitis(M,a);if(kb!=null)best=b1=kb;else{const rem=Math.max(0,c.run-workIn(M.rw,a.S,st.now));best=b1=adv(M.rw,st.now,rem);}}else best=b1=st.now;}
    else for(const c of o.c){if(c.fas){const f=cx.FS[c.m.slice(1)];if(f){const v=fasonEarliest(cx,f,s,c);if(v<best){best=b1=v;}}continue;}
      const M=cx.M[c.m],sm=suMin(o,c,cx);const a=openAt(sm>0?M.sw:M.rw,s);const su=adv(M.sw,a,sm);const e=adv(M.rw,su,c.run);if(e<best){best=e;b1=adv(M.rw,su,Math.min(c.run,ilkRun(o,c,cx)));}}
    fin[o.id]=best;l1[o.id]=b1;}
  const tail={};
  for(let i=order.length-1;i>=0;i--){const o=order[i];let q=0;
    for(const [sid,t] of cx.succ[o.id]||[]){const so=cx.byId[sid];let ps;
      if(so.c.some(c=>c.fas&&!c.opt)){const f=cx.FS[so.c[0].m.slice(1)];ps=f?donusGunu(so.c[0],f,FASON_VARSAYILAN_GUN)*24:0;if(so.c[0].gidis!=null)ps=gidistenDonus(0,ps,so.c[0],st.now);}
      else ps=t==='o'&&!o.c.some(c=>c.fas)?lastLot[sid]:pmin[sid];
      q=Math.max(q,(o.c.some(c=>c.fas)?0:tas)+ps+(tail[sid]||0));}
    tail[o.id]=q;}
  return {head,tail,pmin,fin};
}
// fason kapasitesi yok sayılır, çıkış günü ve saati sayılır: gerçek dönüş bundan erken olamaz
/** @param {Derleme} [cx] @param {any} [f] @param {any} [r] @param {any} [c] */
function fasonEarliest(cx,f,r,c){if(!isFinite(r))return Infinity;if(c&&c.gidis!=null)return gidistenDonus(r,donusGunu(c,f,FASON_VARSAYILAN_GUN)*24,c,cx.st.now);if(f.hemen)return r+donusGunu(c,f,0)*24;for(let d=Math.floor(r/24);d<HDAYS;d++){const dy=cx.days[d];if(dy.tatil||!(f.cikisGunleri||[]).includes(dy.wd))continue;
  const ex=d*24+(f.cikisSaat==null?16:+f.cikisSaat);if(ex<r-1e-9)continue;return ex+donusGunu(c,f,FASON_VARSAYILAN_GUN)*24;}return Infinity;}

/* ---- değişiklik bütçesine indirme: sipariş sipariş başvuru planına geri dönülür ---- */
/** @param {MotorDurumu} [st] @param {any} [plan] @param {any} [ref] @param {any} [k] @param {any} [budget] */
function revertTo(st,plan,ref,k,budget){
  const t0=Date.now(),cx=plan.cx||compile(st),frz=st.now+(st.w.dondurma||0);let cur=plan,E=evaluate(cur,st,ref,true);const failN=(plan.fail||[]).length;
  const changed=pl=>{const by={};for(const id in pl.ops){const r=pl.ops[id],b=ref.ops[id];if(!b||r.pin||r.fas||r.act||r.done||r.S<frz-1e-9)continue;if(b.m!==r.m||Math.abs(b.S-r.S)>.5)(by[r.job]=by[r.job]||[]).push(id);}return by;};
  const modsOf=(by,jid)=>by[jid].filter(id=>cx.byId[id].c.some(c=>c.m===ref.ops[id].m)).map(id=>[id,ref.ops[id].m,ref.ops[id].S]);
  for(let pass=0;E.chg>k&&Date.now()-t0<budget;pass++){const by=changed(cur);const rk=[];
    for(const jid in by){if(Date.now()-t0>budget)break;const mods=modsOf(by,jid);if(!mods.length)continue;
      const p=lnsDecode(st,cur,mods,cx,false),e=evaluate(p,st,ref,true);if((p.fail||[]).length>failN)continue;const dc=E.chg-e.chg;if(dc<=0)continue;rk.push({jid,v:(e.wT-E.wT)/dc});}
    rk.sort((a,b)=>a.v-b.v);let moved=false;
    for(const x of rk){if(E.chg<=k||Date.now()-t0>budget)break;const by2=changed(cur);if(!by2[x.jid])continue;
      const p=lnsDecode(st,cur,modsOf(by2,x.jid),cx,false),e=evaluate(p,st,ref,true);if((p.fail||[]).length>failN||e.chg>=E.chg)continue;cur=p;E=e;moved=true;}
    if(!moved)break;}
  slack(cur,cx);return {plan:cur,e:evaluate(cur,st,ref)};
}

/* ---- değişiklik bütçesine çıkma: en az değişen plandan başlanır, en iyi planın sipariş başına yerleşimleri
   değişiklik başına kazanca göre tek tek eklenir ---- */
/** @param {MotorDurumu} [st] @param {any} [startPlan] @param {any} [topPlan] @param {any} [ref] @param {any} [k] @param {any} [budget] */
function forwardTo(st,startPlan,topPlan,ref,k,budget){
  const t0=Date.now(),cx=startPlan.cx||compile(st),frz=st.now+(st.w.dondurma||0);let cur=startPlan,E=evaluate(cur,st,ref,true);const failN=(startPlan.fail||[]).length;
  const jobs=new Set();for(const id in topPlan.ops){const r=topPlan.ops[id],q=cur.ops[id];if(r.fas||r.pin||r.act||r.done||r.S<frz-1e-9)continue;if(!q||q.m!==r.m||Math.abs(q.S-r.S)>.5)jobs.add(r.job);}
  const modsOf=jid=>cx.jobs[jid].ops.map(o=>topPlan.ops[o.id]).filter(r=>r&&!r.pin&&!r.act&&!r.done&&r.S>=frz-1e-9&&(!cur.ops[r.id]||!cur.ops[r.id].pin)).map(r=>[r.id,r.m,r.S]);
  const rk=[];for(const jid of jobs){if(Date.now()-t0>budget)break;const m=modsOf(jid);if(!m.length)continue;const p=lnsDecode(st,cur,m,cx,false),e=evaluate(p,st,ref,true);
    if((p.fail||[]).length>failN||e.chg>k||cmpEv(e,E)<=0)continue;rk.push({jid,v:(E.wT-e.wT)/Math.max(1,e.chg-E.chg)});}
  rk.sort((a,b)=>b.v-a.v);
  for(const x of rk){if(Date.now()-t0>budget)break;const p=lnsDecode(st,cur,modsOf(x.jid),cx,false),e=evaluate(p,st,ref,true);
    if((p.fail||[]).length>failN||e.chg>k||cmpEv(e,E)<=0)continue;cur=p;E=e;}
  slack(cur,cx);return {plan:cur,e:evaluate(cur,st,ref)};
}

/* ---- parça parça yeniden kurma (büyük komşuluk araması) ----
   Plan tezgâh başına sıra olarak tutulur; sabit kipteki çözücü sırayı takvim ve kaynaklarla gerçek plana çevirir.
   Her turda bir parça sökülür (gecikmiş bir işin kritik işlemi ya da bir tezgâhta ardışık üç-dört işlem),
   o parçanın bütün yerleşimleri denenir, en iyisi kabul edilir. Dondurulmuş ve başlamış işler sökülmez. */
/** @param {MotorDurumu} [st] @param {any} [cur] @param {any} [mods] @param {Derleme} [cx] @param {any} [free] @param {any} [bekletme] */
function lnsDecode(st,cur,mods,cx,free,bekletme){
  const ops={...cur.ops};for(const [id,m,key] of mods)ops[id]={...ops[id],m,S:key};
  // sıra anahtarları dondurma sınırının ötesine sıralı yayılır: anahtar yalnız tezgâhtaki sırayı taşır
  const frz=st.now+(free?0:(st.w.dondurma||0));const mid=new Set(mods.map(x=>x[0]));const mv=Object.values(ops).filter(r=>!r.act&&!r.done&&(free||!r.pin)&&(r.S>=frz-1e-9||mid.has(r.id))).sort((a,b)=>a.S-b.S);
  mv.forEach((r,i)=>{ops[r.id]={...r,S:frz+1+i*1e-3};});
  const fake={...cur,ops,downIds:durusDizini(st).ids};
  // başvuru planı yoksa dondurma da yoktur
  const o={cx,noFreeze:!!free,noSlack:true,liste:true};const a=schedule(st,'sabit',fake,o);if(!bekletme)return a;
  // erteleme kaynak ve ayar sırasını da değiştirir; taşınmamış plan kendini aynen üretsin diye iki çözümden iyisi alınır
  const b=schedule(st,'sabit',fake,{...o,bekletme:true});
  return (b.fail||[]).length<=(a.fail||[]).length&&cmpEv(evaluate(b,st,null,true),evaluate(a,st,null,true))>0?b:a;
}
/* Kişinin kilitlediği işlerden öncülü bitmeden başlayanların sayısı. Değerlendirme rota sırasını saymaz: arama, ardılı kilitli işi
   geciktirmeyi bedelsiz görür. Kişinin kilidi yerinden oynamadığı için böyle bir sonuç onarılamaz; arama sonucu bu sayıyı artırıyorsa alınmaz. */
/** @param {any} p @param {MotorDurumu} st @param {Derleme} cx @param {string[]} [idler] */
function kilitliSiraIhlali(p, st, cx, idler) {
  let n = 0;
  for (const id of idler || Object.keys(st.locks)) {
    const r = p.ops[id], o = cx.byId[id]; if (!r || !o || st.locks[id].gecici) continue;
    if (o.pr.some(([pid, ty]) => { const q = p.ops[pid]; return q && dkSayi(ty === 'o' && !q.fas ? q.lot1 : q.C) > dkSayi(r.S); })) n++;
  }
  return n;
}
/* 5299 (3502-1 a): sırayla yeniden dizilen planda ortak kişi başka işe düşebilir; elle kilitli ya da yeri sabit işin öncülü bir dilim kayıp kilidi
   aşar, kilit yerinde kaldığı için de onarılamaz. Öncül görülen yerinde kilide yetişiyorsa o ve önündeki adımları orada tutulur, öteki işler
   çevresine dizilir. Tutmak başka bir kilidin öncülünü itebilir ya da tezgâhın sırasını değiştirebilir:
   o işler de tutulup yinelenir, son turda görülen planın bütünü tutulur. Sonuç yalnız kilidi aşan öncül azalıyor, bugün yetişen
   hiçbir öncül kaçırmıyor, tezgâhların kuyruk sırası bozulmuyor ve yerleşmeyen iş artmıyorsa alınır. Sabit işi olmayan ya da sırası
   bozulmayan plan bir kez daha dizilmez; çağıranın süresi (buyumeSonu) dolduysa eldeki en iyi sonuç döner. */
/** @param {MotorDurumu} st @param {any} plan @param {any} base @param {any} opt @param {Record<string,{m:string,S:number,why?:any}>} gorulen */
function kilideYetistir(st,plan,base,opt,gorulen){
  const cx=opt.cx,sabit=new Set([...Object.keys(st.locks||{}).filter(id=>!st.locks[id].gecici),...Object.keys(st.sabitYer||{})].filter(id=>cx.byId[id]));
  /* akışlı ardıl ilk partiyle başlar ama öncülünden önce de bitemez */
  const gec=(/** @type {any} */q,/** @type {string} */t,/** @type {any} */r)=>dkSayi(onculAni(q,t))>dkSayi(r.S)||(t==='o'&&!q.fas&&dkSayi(q.C)>dkSayi(r.C));
  const asan=(/** @type {any} */p)=>[...sabit].flatMap(id=>p.ops[id]?cx.byId[id].pr.filter((/** @type {any[]} */[q,t])=>p.ops[q]&&gec(p.ops[q],t,p.ops[id])).map((/** @type {any[]} */[q,t])=>({id,q,t,ad:id+' '+q})):[]);
  const bugun=asan(plan),bilinen=new Set(bugun.map(x=>x.ad));
  /** @type {Record<string,any>} */const tut={};let en=plan,enN=bugun.length,asanlar=bugun,son=plan;
  const zincir=(/** @type {string} */q)=>{if(!cx.byId[q]||tut[q])return;if(gorulen[q])tut[q]=gorulen[q];else if(!(plan.ops[q]&&plan.ops[q].fas))return;for(const [o] of cx.byId[q].pr)zincir(o);};
  /* tezgâhın kuyruğunda yer değiştiren işler: [öndeki, önüne geçen] */
  const degisen=(/** @type {any} */p)=>{/** @type {Record<string,any[]>} */const q={};
    for(const r of /** @type {any[]} */(Object.values(p.ops))){const s=base.ops[r.id];if(s&&!r.fas&&s.m===r.m&&!sabit.has(r.id))(q[r.m]=q[r.m]||[]).push([s.S,r.S,r.id]);}
    return Object.values(q).flatMap(l=>{/** @type {any[]|null} */let en=null;/** @type {string[][]} */const c=[];
      for(const x of l.sort((x,y)=>y[0]-x[0]||(x[2]<y[2]?1:-1)))if(en&&x[1]>en[1]+1e-6)c.push([x[2],en[2]]);else en=x;
      return c;});};
  /** @type {Set<string>|null} */let bugunDegisen=null;/** @type {string[][]} */let yeniDegisen=[];
  for(let tur=0;tur<4&&enN>0;tur++){if(opt.buyumeSonu!=null&&Date.now()>=opt.buyumeSonu)break;
    const once=Object.keys(tut).length;
    for(const {id,q,t} of asanlar){const r=kilitYeri(cx.byId[q],gorulen[q],cx);if(r?!gec(r,t,son.ops[id]):son.ops[q].fas)zincir(q);}
    for(const id of yeniDegisen.flat())zincir(id);
    if(tur===3)for(const id in gorulen)if(cx.byId[id])tut[id]=gorulen[id];
    if(Object.keys(tut).length===once)break;
    son=schedule(st,'sabit',base,{...opt,tut});asanlar=asan(son);
    bugunDegisen=bugunDegisen||new Set(degisen(plan).map(x=>x[0]));yeniDegisen=degisen(son).filter(x=>!(/** @type {Set<string>} */(bugunDegisen)).has(x[0]));
    if((son.fail||[]).length>(plan.fail||[]).length)break;
    if(asanlar.length<enN&&!yeniDegisen.length&&asanlar.every(x=>bilinen.has(x.ad))){en=son;enN=asanlar.length;}}
  return en;
}
/** @param {MotorDurumu} [st] @param {any} [start] @param {any} [ref] @param {any} [opt] */
function lns(st,start,ref,opt={}){
  const t0=Date.now(),cx=start.cx||compile(st),budget=opt.ms||1500,maxChg=opt.maxChg==null?Infinity:opt.maxChg;
  const R=rng(opt.seed||17),free=opt.free!=null?!!opt.free:!ref,frz=free?st.now:st.now+(st.w.dondurma||0);
  let cur=start,E=evaluate(cur,st,ref),failN=(cur.fail||[]).length;const E0=E;let dec=0,acc=0;const log=[];
  /* Değerlendirme rota sırasını saymaz: kişinin kilitlediği adımın öncülünü kilidin sonrasına iten aday bedelsiz görünür ve onarılamaz.
     Böyle adımların sayısını artıran aday alınmaz. Elle kilit yoksa denetim hiç çalışmaz. */
  const elle=Object.keys(st.locks||{}).filter(id=>!st.locks[id].gecici);
  const ok=(p,e)=>(p.fail||[]).length<=failN&&e.chg<=maxChg&&(!elle.length||kilitliSiraIhlali(p,st,cx,elle)<=kilitliSiraIhlali(cur,st,cx,elle));
  { const p=lnsDecode(st,cur,[],cx,free),e=evaluate(p,st,ref);dec++;if(ok(p,e)&&cmpEv(e,E)>=0){slack(p,cx);cur=p;E=e;} }
  /* 4824: elle sıradaki işin tezgâhtaki yerini sıra belirler; aynı tezgâhta yalnız böyle işleri oynatan aday aynı planı verir, denenmez. */
  const siraDisi=(/** @type {[string,string,number][]} */mods)=>!!st.siraKur&&mods.every(([id,m])=>!!istYeri(st,cx.byId[id])||(!!st.sira&&Object.hasOwn(st.sira,cx.byId[id].job)&&cur.ops[id].m===m));
  const movable=r=>r&&!r.act&&!r.done&&(free||!r.pin)&&!r.fas&&r.S>=frz-1e-9&&!st.locks[r.id];
  let stale=0;const tried=new Set();const HT=lbHeadsTails(st,cx);
  const machQ=pl=>{const byM={};for(const r of Object.values(pl.ops))if(!r.fas)(byM[r.m]=byM[r.m]||[]).push(r);for(const m in byM)byM[m].sort((a,b)=>a.S-b.S);return byM;};
  const zincirMods=(pl,jid,variant)=>{const byM=machQ(pl),mods=[];
    for(const o of cx.jobs[jid].ops){const r=pl.ops[o.id];
      // fason adımının sırası da öne alınır: yoksa eski sırasında bekler, ardındaki tezgâh kuyruğu tıkanır
      if(r&&r.fas&&!r.pin&&!r.act&&!r.done&&r.S>=frz-1e-9){mods.push([o.id,r.m,Math.max(frz,HT.head[o.id])]);continue;}
      if(!movable(r))continue;
      let m=r.m;if(variant!=='ayni'){const ms=o.c.filter(c=>!c.fas&&!c.opt&&(!st.pref[o.id]||st.pref[o.id]===c.m));if(ms.length){const f=ms.reduce((a,b)=>b.run+b.su<a.run+a.su?b:a);if(variant==='hizli'||R.u()<.5)m=f.m;}}
      const tgt=Math.max(frz,HT.head[o.id]);const q=(byM[m]||[]).filter(z=>z.id!==o.id);let i=q.findIndex(z=>z.S>=tgt-1e-9);if(i<0)i=q.length;
      while(i>0&&!movable(q[i-1])&&q[i-1].S>=tgt)i--;
      const lo=i>0?Math.max(q[i-1].S,frz):frz,hi=i<q.length?q[i].S:lo+48;mods.push([o.id,m,i<q.length?Math.min(hi-1e-3,Math.max(lo,tgt)):Math.max(lo,tgt)+1e-3]);}
    return mods;};
  while(Date.now()-t0<budget&&stale<40){
    const byM={};for(const r of Object.values(cur.ops))if(!r.fas)(byM[r.m]=byM[r.m]||[]).push(r);for(const m in byM)byM[m].sort((a,b)=>a.S-b.S);
    const late=Object.values(E.J).filter(x=>x.T>0);
    const crit=Object.values(cur.ops).filter(r=>movable(r)&&E.J[r.job]&&E.J[r.job].T>0&&r.sl!=null&&r.sl<=.5);
    const cands=[];const key=(q,i)=>{const a=q[i-1],b=q[i];const lo=a?Math.max(a.S,frz):frz,hi=b?b.S:lo+48;return (lo+hi)/2;};
    const lateJ=late.map(x=>x.id).filter(id=>cx.jobs[id].ops.some(o=>movable(cur.ops[o.id])));
    // ilk tur: gecikmiş siparişler ağırlıklı gecikme sırasıyla tek tek zincir olarak öne alınır
    const sweep=lateJ.filter(id=>!tried.has(id)).sort((a,b)=>E.J[b].T*isAgirligi(cx.jobs[b])-E.J[a].T*isAgirligi(cx.jobs[a]));
    const ru=R.u();const kind=sweep.length?'zincir':lateJ.length&&ru<.35?'zincir':crit.length&&ru<.75?'one':'pencere';
    let x=null,tag='';
    if(kind==='zincir'){
      // gecikmiş siparişin bütün işlemleri kapasitesiz en erken başlama anlarının hemen önüne alınır
      let tot=0;const wv=lateJ.map(id=>{const v=(E.J[id].T||0)*isAgirligi(cx.jobs[id])+.01;tot+=v;return v;});let u=R.u()*tot,jid=lateJ[0];
      for(let i=0;i<lateJ.length;i++){u-=wv[i];if(u<=0){jid=lateJ[i];break;}}
      if(sweep.length){jid=sweep[0];tried.add(jid);}
      tag='zincir '+jid;x={id:jid};
      for(const variant of ['ayni','hizli','karisik','karisik','karisik','karisik']){const mods=zincirMods(cur,jid,variant);if(mods.length)cands.push(mods);}
    } else if(kind==='one'&&crit.length){
      // ağırlıklı gecikmeye göre seç
      let tot=0;const wv=crit.map(r=>{const v=(E.J[r.job].T||0)*isAgirligi(cx.jobs[r.job])+.01;tot+=v;return v;});
      let u=R.u()*tot;for(let i=0;i<crit.length;i++){u-=wv[i];if(u<=0){x=crit[i];break;}}x=x||crit[0];tag='öne al';
      const o=cx.byId[x.id];
      for(const c of o.c){if(c.fas||(st.pref[o.id]&&st.pref[o.id]!==c.m))continue;
        const q=(byM[c.m]||[]).filter(r=>r.id!==x.id);let pos=q.findIndex(r=>r.S>x.S);if(pos<0)pos=q.length;
        for(let i=pos;i>=Math.max(0,pos-7);i--){if(q[i]&&!movable(q[i])&&i<pos)break;if(c.m===x.m&&i===pos)continue;cands.push([[x.id,c.m,key(q,i)]]);}}
    } else {
      const ms=Object.keys(byM).filter(m=>byM[m].filter(movable).length>=3);if(!ms.length)break;
      const prefer=ms.filter(m=>byM[m].some(r=>movable(r)&&E.J[r.job]&&E.J[r.job].T>0));
      const m=(prefer.length&&R.u()<.8?prefer:ms)[Math.floor(R.u()*(prefer.length&&R.u()<.8?prefer:ms).length)]||ms[0];
      const q=byM[m];const idx=q.map((r,i)=>movable(r)?i:-1).filter(i=>i>=0);
      const L=Math.min(4,idx.length);const st0=idx[Math.floor(R.u()*(idx.length-L+1))];
      const win=[];for(let i=st0;i<q.length&&win.length<L;i++){if(!movable(q[i]))break;win.push(q[i]);}
      if(win.length<2){stale++;continue;}tag='pencere '+m;x=win[0];
      const keys=win.map(r=>r.S);
      const perm=a=>a.length<=1?[a]:a.flatMap((v,i)=>perm(a.slice(0,i).concat(a.slice(i+1))).map(p=>[v,...p]));
      for(const p of perm(win.map((_,i)=>i))){if(p.every((v,i)=>v===i))continue;cands.push(p.map((v,i)=>[win[v].id,m,keys[i]]));}
    }
    let best=null;
    for(const mods of cands){if(Date.now()-t0>budget)break;if(siraDisi(mods))continue;const p=lnsDecode(st,cur,mods,cx,free);dec++;const e=evaluate(p,st,ref,true);
      if(ok(p,e)&&cmpEv(e,E)>0&&(!best||cmpEv(e,best.e)>0))best={p,e,mods};
      // ikinci derece: hedef sipariş kazandı ama başkaları geciktiyse, yeni gecikenler de zincirle öne alınır
      else if(kind==='zincir'&&x&&e.J[x.id]&&E.J[x.id]&&e.J[x.id].T<E.J[x.id].T-.5){
        const l2=Object.values(e.J).filter(z=>z.T>0&&z.id!==x.id&&(!E.J[z.id]||z.T>E.J[z.id].T+.5)).sort((a,b)=>b.T*isAgirligi(cx.jobs[b.id])-a.T*isAgirligi(cx.jobs[a.id])).slice(0,3);
        let p2=p,e2=e;
        for(const z of l2){let bz=null;for(const v of ['ayni','hizli']){if(Date.now()-t0>budget)break;const m2=zincirMods(p2,z.id,v);if(!m2.length)continue;const p3=lnsDecode(st,p2,m2,cx,free);dec++;const e3=evaluate(p3,st,ref,true);if(cmpEv(e3,e2)>0&&(!bz||cmpEv(e3,bz.e)>0))bz={p:p3,e:e3};}
          if(bz){p2=bz.p;e2=bz.e;}}
        if(ok(p2,e2)&&cmpEv(e2,E)>0&&(!best||cmpEv(e2,best.e)>0))best={p:p2,e:e2,mods};}}
    if(best){log.push({tur:tag,id:x&&x.id,by:lexWhy(best.e,E),dW:E.wT-best.e.wT,dChg:best.e.chg-E.chg,dSu:E.suH-best.e.suH});cur=best.p;slack(cur,cx);E=best.e;acc++;stale=0;if(kind==='zincir')tried.clear();}else stale++;
  }
  return {plan:cur,e:evaluate(cur,st,ref),e0:E0,dec,acc,log,ms:Date.now()-t0};
}

