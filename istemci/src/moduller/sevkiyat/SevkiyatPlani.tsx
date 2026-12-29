// Günün sevkiyatı dört sıralı adımda (4316 madde 5; önce 3348 a beş adım): Araca ver, Onayla, Yükle, Teslim. Plana alınacak
// kayıtlar Araca ver adımında havuzun üstünde kısa listedir (hafta görünümünde şerit). Adım şeridi tıklanır; seçilmeyince planın
// durumundan sıradaki adım açılır. Araca ver, Onayla ve Teslim aynı plan ekranıdır: havuz ve her araç bir sütun (3489 b), harita isteğe bağlı.
// Adımın asıl eylemi adım cümlesinin yanındadır; dağıtım ayarları tek menüdedir.
// Her değişiklik planı sunucuya kaydeder; saatler, uyarılar ve onay engelleri sunucudan gelir.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Amac, Bekleyen, GunPlaniCevabi, Is } from '#paylasilan/sozlesme/sevkiyat.ts';
import { CokSatir, Dugme, DurumKutusu, Menu, OnayPenceresi, Pencere, Rozet, Sekmeler, Simge, useBildirim, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { aracOnayliMi, hepsiOnayliMi, kapaliAraclar, onaysizDolular, YOLDAKI_VAR, yoldakiVar } from './arac-paneli.ts';
import { SeferSatiri } from './SeferSatiri.tsx';
import { AracRotasi } from './AracRotasi.tsx';
import { BekleyenIsler, isBasligi } from './BekleyenIsler.tsx';
import { AMAC_ADI, AMACLAR, GUN_TIPI_ADI, bugun, gunAdi, gunKaydir, isaretli, kilometreMetni, paraMetni, rotaKilometresi, sureMetni, yaklasikMi, yukuBilinmeyenMetni } from './bicim.ts';
import type { HaritaCizgisi, HaritaIsareti, Konum } from '../../ortak/harita/Harita.tsx';
import { HaritaPaneli } from './HaritaPaneli.tsx';
import { IsFormu, isinGovdesi } from './IsFormu.tsx';
import {
  araDonusEkle, bekleyeneAl, isiTasi, kilitDegistir, kilitsizleriBosalt, ogeyiSil, ogeyiTasi, plandakiRotalar, type Rotalar, yukuBilinmeyenler,
} from './rota-duzeni.ts';
import { HazirlaAdimi } from './HazirlaAdimi.tsx';
import { DigerSayfalar } from './DigerSayfalar.tsx';
import { HaftaPanosu } from './HaftaPanosu.tsx';
import { TetikDugmesi, isKalemleri } from './TetikDugmesi.tsx';
import { aracYukleri, durakPaletiGecerliMi, onayliYukler } from './duraklar.ts';
import { useGunKontrolu } from './kontrol-listesi.ts';
import { YukleAdimi, aracOzeti } from './YukleAdimi.tsx';
import { useBekleyenler, useDurakPaletiYaziliyor, useGunPlani, useIsKomutu, usePlanKomutu, useTumIsler, useYetki, type PlanKomutu } from './veri.ts';
import './sevkiyat.css';

const RENK_SAYISI = 6;
interface Adim { rotalar: Rotalar; amac: Amac; etiket: string }

function ozetMetni(plan: GunPlaniCevabi, kip: 'dagit' | 'yerlestir', amac: Amac) {
  const planIsleri = new Map(plan.isler.map((i) => [i.id, i])), bilinmeyen = yukuBilinmeyenler(plan.rotalar, (id) => planIsleri.get(id));
  const kullanilan = plan.toplam?.kullanilanArac ?? 0;
  return `${kip === 'dagit' ? 'Otomatik dağıtıldı' : 'Bekleyenler yerleştirildi'} (${AMAC_ADI[amac].toLocaleLowerCase('tr')}) · ${kullanilan} araç`
    + `${plan.toplam ? ` · ${rotaKilometresi({ kilometre: plan.toplam.kilometre, yaklasik: yaklasikMi(plan) })}` : ''}${plan.yerlesemeyen.length ? ` · ${plan.yerlesemeyen.length} iş yerleşemedi` : ''}${bilinmeyen ? ` · ${yukuBilinmeyenMetni(bilinmeyen)}` : ''}`;
}

// 4316: Hafta sayfası haftayla açılır; gün başlığı ya da "Gün" seçimi günün ekranını açar (adres ?tarih= ya da ?gorunum=gun).
export function SevkiyatPlani() {
  const [adres, setAdres] = useSearchParams();
  const kip = adres.get('gorunum') === 'gun' || adres.has('tarih') ? 'gun' : 'hafta';
  return (
    <div className="tc-hf-sayfa">
      <div className="tc-sevkiyat-ust">
        <div className="tc-hf-kip" role="group" aria-label="Görünüm">
          <Dugme simge="calendar" aria-pressed={kip === 'hafta'} onClick={() => setAdres({})}>Hafta</Dugme>
          <Dugme simge="route" aria-pressed={kip === 'gun'} onClick={() => setAdres({ gorunum: 'gun' })}>Gün</Dugme>
        </div>
        <DigerSayfalar />
      </div>
      {kip === 'hafta' ? <HaftaPanosu gunuAc={(t) => setAdres({ tarih: t })} /> : <GunPlani />}
    </div>
  );
}

function GunPlani() {
  const [adres, setAdres] = useSearchParams();
  const tarih = adres.get('tarih') ?? bugun();
  const ileriTarihli = tarih > bugun();
  const plan = useGunPlani(tarih);
  const komut = usePlanKomutu(tarih);
  const isKomutu = useIsKomutu();
  // Açık kalemler aralıktan bağımsız gelir; gün aralığı yalnız o gün kapananları ekler.
  const gunSatirlari = useTumIsler(tarih, tarih).data;
  const kontrol = useGunKontrolu(tarih).data;
  const kalemler = isKalemleri(gunSatirlari);
  const yetki = useYetki();
  const [amacSecimi, setAmacSecimi] = useState<Amac | null>(null);
  const [secili, setSecili] = useState<number | null>(null);
  // Haritayı isteyen açar; dar ekranda tek sütun görünür (havuz ya da bir araç).
  const [haritaAcik, setHaritaAcik] = useState(false);
  const [sutun, setSutun] = useState<string | null>(null);
  const [vurgulu, setVurgulu] = useState<string | null>(null);
  const [form, setForm] = useState<{ is: Is | null; bekleyen?: Bekleyen } | null>(null);
  const bekleyenler = useBekleyenler();
  const [iptalOnayi, setIptalOnayi] = useState<Is | null>(null);
  // Yapılamadı işaretlenirken neden sorulur (isteğe bağlı); iş havuza döner.
  const [yapilamadi, setYapilamadi] = useState<{ is: Is; not: string } | null>(null);
  // Bekleyen iş varken onay uyarıyla sorulur (karar, açık soru 7): onaylanan araçlarda o işler yoktur.
  const [onayUyarisi, setOnayUyarisi] = useState(false);
  const { bildir } = useBildirim();
  const gecmis = useRef<{ geri: Adim[]; ileri: Adim[] }>({ geri: [], ileri: [] });
  const [, gecmisDegisti] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { gecmis.current = { geri: [], ileri: [] }; setAmacSecimi(null); setSecili(null); gecmisDegisti(); }, [tarih]);

  const veri = plan.data;
  const amac = amacSecimi ?? veri?.amac ?? 'sure';
  // Eski düzende bütün günü birlikte onaylanmış plan değişmez; ötekilerde onay aracındır.
  const gunKilitli = Boolean(veri?.onaylandi);
  const paletYaziliyor = useDurakPaletiYaziliyor();
  const duzenlenebilir = yetki.planYaz && !gunKilitli && !komut.isPending && !paletYaziliyor && Boolean(veri);
  const isler = useMemo(() => new Map((veri?.isler ?? []).map((i) => [i.id, i])), [veri]);
  const noktalar = useMemo(() => new Map((veri?.noktalar ?? []).map((n) => [n.id, n])), [veri]);
  const renkler = useMemo(() => new Map((veri?.araclar ?? []).map((a, i) => [a.id, (i % RENK_SAYISI) + 1])), [veri]);

  // Stokun sevk uyarısı (147 b: red parça uyarıyla sevke çıkar) kullanıcı kapatana kadar kalır; okunmadan kaybolmamalı.
  const stokUyarilari = (uyarilar: string[] | undefined) => { if (uyarilar?.length) bildir('hata', uyarilar.join(' ')); };
  const gonder = (k: PlanKomutu, basari?: (p: GunPlaniCevabi) => string, gecmiseYaz?: string) => {
    if (gecmiseYaz && veri) { gecmis.current.geri.push({ rotalar: plandakiRotalar(veri), amac: veri.amac, etiket: gecmiseYaz }); gecmis.current.ileri = []; }
    komut.mutate(k, {
      onSuccess: (p) => { if (basari) bildir('tamam', basari(p)); stokUyarilari(p.uyarilar); gecmisDegisti(); },
      onError: (h) => { if (gecmiseYaz) gecmis.current.geri.pop(); bildir('hata', hataIletisi(h, 'İşlem yapılamadı')); gecmisDegisti(); },
    });
  };
  const planiOnayla = () => { if (veri?.surum != null) gonder({ tur: 'onayla', govde: { surum: veri.surum } }, () => 'Araçlar onaylandı; tahmini saatler kaydedildi.'); };
  const kaydet = (rotalar: Rotalar, etiket: string, yeniAmac = amac) => {
    if (!veri) return;
    gonder({ tur: 'kaydet', govde: { amac: yeniAmac, rotalar, surum: veri.surum } }, undefined, etiket);
  };
  const dagit = (kip: 'dagit' | 'yerlestir') => {
    if (!veri) return;
    const kilitli = veri.rotalar.filter((r) => r.kilitli).map((r) => r.aracId);
    gonder({ tur: kip, govde: { amac, kilitliAraclar: kilitli, surum: veri.surum } }, (p) => ozetMetni(p, kip, amac), kip === 'dagit' ? 'Otomatik dağıtım' : 'Bekleyenleri yerleştirme');
  };
  const gecmistenDon = (yon: 'geri' | 'ileri') => {
    if (!veri || !duzenlenebilir) return;
    const kaynak = gecmis.current[yon], hedef = gecmis.current[yon === 'geri' ? 'ileri' : 'geri'], adim = kaynak.pop();
    if (!adim) return;
    hedef.push({ rotalar: plandakiRotalar(veri), amac: veri.amac, etiket: adim.etiket });
    komut.mutate({ tur: 'kaydet', govde: { amac: adim.amac, rotalar: adim.rotalar, surum: veri.surum } }, {
      onSuccess: () => { setAmacSecimi(null); bildir('bilgi', `${yon === 'geri' ? 'Geri alındı' : 'Yinelendi'}: ${adim.etiket}`); gecmisDegisti(); },
      onError: (h) => { hedef.pop(); kaynak.push(adim); bildir('hata', hataIletisi(h, 'İşlem yapılamadı')); gecmisDegisti(); },
    });
  };
  // Ctrl+Z / Ctrl+Y (yazı alanı dışında)
  const gecmisKolu = useRef(gecmistenDon); gecmisKolu.current = gecmistenDon;
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement | null)?.closest('input,textarea,select')) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); gecmisKolu.current('geri'); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); gecmisKolu.current('ileri'); }
    };
    window.addEventListener('keydown', tus); return () => window.removeEventListener('keydown', tus);
  }, []);
  const amacDegistir = (yeni: Amac) => {
    setAmacSecimi(yeni);
    // Var olan plan yeni amaçla yeniden değerlendirilir (aynı araçlar ve sıra).
    if (veri && veri.surum !== null && duzenlenebilir && yeni !== veri.amac) kaydet(plandakiRotalar(veri), `Amaç: ${AMAC_ADI[yeni]}`, yeni);
  };
  const isTuru = (isId: number) => isler.get(isId)?.tur ?? 'teslimat';
  const isiTasiKomutu = (isId: number, aracId: number | null, sira?: number) => {
    if (!veri) return;
    const ad = aracId === null ? 'bekleyenler' : veri.araclar.find((a) => a.id === aracId)?.ad ?? '';
    const is = isler.get(isId), etiket = `${is ? isBasligi(is, noktalar) : 'İş'} → ${ad}`;
    kaydet(aracId === null ? bekleyeneAl(plandakiRotalar(veri), isId) : isiTasi(plandakiRotalar(veri), isId, isTuru(isId), aracId, sira), etiket);
    setVurgulu(aracId === null ? null : `${aracId}|${isId}`);
  };
  const sabitle = (is: Is, aracId: number | null) => {
    isKomutu.mutate({ tur: 'guncelle', id: is.id, govde: { ...isinGovdesi(is), sabitAracId: aracId, surum: is.surum } }, { onError: (h) => bildir('hata', hataIletisi(h, 'İş güncellenemedi')) });
  };

  // ---- harita katmanları ----
  const harita = useMemo(() => {
    const cizgiler: HaritaCizgisi[] = [], isaretler: HaritaIsareti[] = [], tumu: Konum[] = [], secilen: Konum[] = [];
    if (!veri) return { cizgiler, isaretler, sigdirma: null };
    const konum = (id: number | null) => (id === null ? undefined : noktalar.get(id));
    for (const r of veri.rotalar) {
      const renk = renkler.get(r.aracId) ?? 1, soluk = secili !== null && secili !== r.aracId;
      if (r.hesap) {
        cizgiler.push({ renk, cizgi: r.hesap.cizgi, soluk });
        for (const c of r.hesap.cizgi) { tumu.push(...c); if (secili === r.aracId) secilen.push(...c); }
      }
      let no = 0;
      for (const o of r.ogeler) {
        if ('araDonus' in o) continue;
        const is = isler.get(o.isId), n = is && konum(o.alis ? is.alisNoktasiId : is.birakisNoktasiId); if (!n) continue; no++;
        isaretler.push({ boylam: n.boylam, enlem: n.enlem, etiket: String(no), renk, sekil: o.alis ? 'kare' : 'yuvarlak', ok: o.alis ? '↑' : '↓', soluk, anahtar: `${r.aracId}|${o.isId}`, vurgu: vurgulu === `${r.aracId}|${o.isId}` });
      }
    }
    for (const id of veri.bekleyen) {
      const is = isler.get(id); if (!is) continue;
      for (const [noktaId, alis] of [[is.alisNoktasiId, true], [is.birakisNoktasiId, false]] as const) {
        const n = konum(noktaId); if (!n) continue;
        isaretler.push({ boylam: n.boylam, enlem: n.enlem, etiket: is.tur === 'aktarma' ? '⇄' : '', renk: 0, sekil: alis ? 'kare' : 'yuvarlak', ok: alis ? '↑' : '↓', bos: true, anahtar: `bek|${id}` });
      }
    }
    const noktalarSigdir = secilen.length ? secilen : tumu;
    return { cizgiler, isaretler, sigdirma: noktalarSigdir.length ? { anahtar: `${tarih}|${secili ?? '*'}|${cizgiler.length}`, noktalar: noktalarSigdir } : null };
  }, [veri, isler, noktalar, renkler, secili, vurgulu, tarih]);
  const isaretSecildi = (anahtar: string) => {
    const [bas, isId] = anahtar.split('|');
    if (bas === 'bek') { if (secili !== null && duzenlenebilir) isiTasiKomutu(Number(isId), secili); return; }
    setSecili(Number(bas)); setVurgulu(anahtar);
  };
  // Vurgulanan durak çizildikten sonra görünür alana kaydırılır.
  useEffect(() => { if (vurgulu) document.querySelector('[data-vurgu]')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }, [vurgulu]);
  // Ctrl K komutu (`?yeni=1`) ve irsaliye araması (`?is=<id>`) formu açar; yazma yine formun ucundadır. Yazamayana, onaylı planda
  // ya da yoldaki/tamamlanmış işte form açılmaz, gün planı görünür. Yetki oturumla gelir; o zamana kadar sorgu bekler, okununca silinir.
  const yeniIstegi = adres.get('yeni') === '1';
  const isIstegi = Number(adres.get('is') ?? Number.NaN);
  useEffect(() => {
    if (!veri || !yetki.isYaz || (!yeniIstegi && !Number.isInteger(isIstegi))) return;
    const acilacak = veri.isler.find((i) => i.id === isIstegi);
    if (!veri.onaylandi) {
      if (yeniIstegi) setForm({ is: null });
      else if (acilacak && (acilacak.durum === 'havuzda' || acilacak.durum === 'planlandi')) setForm({ is: acilacak });
    }
    setAdres((o) => { const s = new URLSearchParams(o); s.delete('yeni'); s.delete('is'); return s; }, { replace: true });
  }, [veri, yeniIstegi, isIstegi, yetki.isYaz, setAdres]);

  if (plan.isPending) return <div className="tc-sevkiyat"><DurumKutusu durum="yukleniyor" /></div>;
  if (plan.isError || !veri) return <div className="tc-sevkiyat"><DurumKutusu durum="hata" mesaj={hataIletisi(plan.error, 'Gün planı alınamadı')} yenile={() => void plan.refetch()} /></div>;

  // Rotadaki işler (götürülemeyen iş yeniden havuzdadır); elle kapatılıp rotada olmayan iş ne havuzdadır ne yerleşmiştir.
  const kalmayan = new Set(veri.sonuclar.filter((s) => s.sonuc === 'yapilamadi').map((s) => `${String(s.aracId)}|${String(s.isId)}`));
  const yerlesen = new Set(veri.rotalar.flatMap((r) => r.ogeler.flatMap((o) => ('isId' in o && !kalmayan.has(`${String(r.aracId)}|${String(o.isId)}`) ? [o.isId] : [])))).size;
  const kapali = kapaliAraclar(veri);
  const onayli = hepsiOnayliMi(veri), onaysizlar = onaysizDolular(veri), onayliIsler = veri.rotalar.filter((r) => aracOnayliMi(veri, r.aracId) && r.ogeler.length > 0);
  const yoldaki = onayliIsler.reduce((t, r) => t + new Set(r.ogeler.flatMap((o) => ('isId' in o ? [o.isId] : []))).size, 0);
  const cikmayan = gunKilitli ? 0 : onayliIsler.filter((r) => r.yolaCikis === null).length;
  const toplamIs = yerlesen + veri.bekleyen.length;
  const uyariSayisi = onaysizlar.reduce((t, r) => t + (r.hesap ? r.hesap.uyarilar.length + r.hesap.duraklar.filter((d) => d.uyarilar.length).length : 0), 0);
  const cikislar = veri.rotalar.flatMap((r) => (r.hesap ? [r.hesap.cikis] : []));
  const trafikDakikasi = (secili !== null ? veri.rotalar.find((r) => r.aracId === secili)?.hesap?.cikis : undefined) ?? (cikislar.length ? Math.min(...cikislar) : 480);
  const { geri, ileri } = gecmis.current;
  // Plan kurulduysa (en az bir araçta iş) asıl eylem onaydır; kurulmadıysa dağıtmaktır. Ekranda tek birincil düğme olur.
  const planKurulu = veri.rotalar.some((r) => r.ogeler.length > 0);
  // Boş günde birincil "İlk işi ekle"dir; tek birincil kuralı (2155-9 a) gereği üstteki dağıtım ikincil kalır.
  const bosGun = !toplamIs && !veri.isler.length;
  const toplam = veri.toplam;
  const farklar = toplam && yerlesen > 0 ? Object.fromEntries(veri.karsilastirma.map((k) => [k.amac,
    `${isaretli(k.kilometre - toplam.kilometre, kilometreMetni)} · ${isaretli(k.surusDakika - toplam.surusDakika, (v) => `${Math.round(v)} dk`)}${k.maliyet !== null && toplam.maliyet !== null ? ` · ${isaretli(k.maliyet - toplam.maliyet, paraMetni)}` : ''}`])) : undefined;
  // Harita engeli sıradaki adım satırında yazar; listede ikinci kez gösterilmez.
  const engelListesi = veri.haritaVar ? veri.onayEngelleri : veri.onayEngelleri.filter((e) => !e.startsWith('Harita paketi'));
  const kullanilan = veri.rotalar.filter((r) => r.ogeler.length > 0).length;
  const yuk = aracOzeti(onayliYukler(veri, isler).flatMap((a) => a.duraklar), kalemler, kontrol);
  const sevkeHazir = bekleyenler.data?.length ?? 0, bilinmeyenSayisi = yukuBilinmeyenler(onaysizlar, (id) => isler.get(id));
  const adimlar = akisAdimlari({ veri, onayli, yoldaki, yerlesen, uyariSayisi, sevkeHazir, yuk });
  // Eski bağlantı (?adim=hazirla) Araca ver adımını açar ve plana alınacak listesini açık getirir.
  const eskiHazirla = adres.get('adim') === 'hazirla';
  const secilenAdim = eskiHazirla ? 'dagit' : AKIS_ADIMLARI.find((a) => a === adres.get('adim')) ?? null;
  const acikAdim: AkisAdimi = secilenAdim ?? varsayilanAdim({ veri, onayli, yerlesen, sevkeHazir, yuk });
  const adimSec = (a: AkisAdimi) => setAdres((o) => { const y = new URLSearchParams(o); y.set('adim', a); return y; });
  const adim = acikAdim === 'yukle' && yoldaki > 0
      ? (yuk.cikis || yuk.hazirDegil || yuk.irsaliye || yuk.liste
        ? { ton: 'uyari' as const, metin: [yuk.cikis ? `${yuk.cikis} durakta çıkış bekliyor` : '', yuk.hazirDegil ? `${yuk.hazirDegil} durağın kalemi hazır değil` : '', yuk.irsaliye ? `${yuk.irsaliye} irsaliyenin no'su eksik` : '', yuk.liste ? `${yuk.liste} durağın kontrol listesi bekliyor` : ''].filter(Boolean).join(', ') + '.'
          + (yuk.cikis || yuk.irsaliye || yuk.liste ? ` Satırdan ${[yuk.cikis ? 'çıkışı yapın' : '', yuk.irsaliye ? 'irsaliye no girin' : '', yuk.liste ? 'kontrol listesini doldurun' : ''].filter(Boolean).join(', ')}.` : '')
          + (yuk.hazirDegil ? ' Hazır olmayan kalem bitince ya da sevkiyat sorumlusu erken çıkış verince depoya düşer.' : '') }
        : { ton: 'tamam' as const, metin: 'Bütün araçlar yüklendi; teslim sonuçlarını “Teslim” adımında girin.' })
      : siradakiAdim({ veri, onayli, yoldaki, cikmayan, yerlesen, uyariSayisi, planYaz: yetki.planYaz, onaylayabilir: yetki.onayla, isYaz: yetki.isYaz, ayarYaz: yetki.sahip('ayarlar.yaz'), tarih, sevkeHazir, bilinmeyenSayisi });
  const durumGonder = (is: Is, durum: 'tamamlandi' | 'yapilamadi' | 'havuzda' | 'yolda', not: string | null = null) => {
    const ileti = { tamamlandi: 'İş tamamlandı.', yapilamadi: 'Yapılamadı: iş havuza döndü; bugün başka araca verilebilir, verilmezse ertesi güne geçer.', havuzda: 'İş yeniden açıldı; sevkiyat havuzunda.', yolda: 'Sonuç geri alındı; iş yolda.' }[durum];
    isKomutu.mutate({ tur: 'durum', id: is.id, govde: { durum, tarih, not } }, {
      onSuccess: (c) => {
        // Malı gelmiş alma işi kapanır; havuza döndüğünü söyleyen ileti yanlış olurdu.
        if (c.kapandi) bildir('uyari', (c.uyarilar ?? []).join(' '), { sure: 8000 }); else { bildir('tamam', ileti); stokUyarilari(c.uyarilar); }
        setYapilamadi(null);
      },
      onError: (h) => bildir('hata', hataIletisi(h, 'Durum değiştirilemedi')),
    });
  };
  const islemler = {
    duzenle: (is: Is) => setForm({ is }), iptalEt: setIptalOnayi, sabitle,
    durumDegistir: (is: Is, durum: 'tamamlandi' | 'yapilamadi' | 'havuzda' | 'yolda') => (durum === 'yapilamadi' ? setYapilamadi({ is, not: '' }) : durumGonder(is, durum)),
  };
  const tetik = (is: Is) => <TetikDugmesi kalemler={kalemler.get(is.id)} />;
  const sonucHaritasi = (aracId: number) => new Map(veri.sonuclar.filter((x) => x.aracId === aracId).map((x) => [x.isId, { sonuc: x.sonuc, not: x.not }]));
  const planEkrani = acikAdim === 'dagit' || acikAdim === 'onay' || acikAdim === 'teslim';
  // Sütun sekmeleri yalnız dar ekranda görünür (CSS); geniş ekranda bütün sütunlar yan yanadır.
  // Onaylı planda boş havuz iş görmez; sütunu kaldırınca araçlar geniş ekrana sığar.
  const havuzSutunu = veri.isler.length > 0 && !(onayli && veri.bekleyen.length === 0);
  const sutunlar = [
    ...(havuzSutunu ? [{ anahtar: 'havuz', baslik: 'Havuz', simge: 'layers' as const, sayi: veri.bekleyen.length }] : []),
    ...veri.araclar.map((a) => ({ anahtar: `arac-${a.id}`, baslik: a.ad, simge: 'truck' as const })),
  ];
  // Seçilmemişse işi olan ilk sütun açılır: havuzda iş varsa havuz, yoksa durağı olan ilk araç.
  const isliSutun = veri.bekleyen.length && havuzSutunu ? 'havuz'
    : veri.araclar.find((a) => veri.rotalar.some((r) => r.aracId === a.id && r.ogeler.length > 0));
  const varsayilanSutun = typeof isliSutun === 'string' ? isliSutun : isliSutun ? `arac-${isliSutun.id}` : sutunlar[0]?.anahtar ?? 'havuz';
  const acikSutun = sutun !== null && sutunlar.some((x) => x.anahtar === sutun) ? sutun : varsayilanSutun;
  const bekleyenSayisi = veri.bekleyen.length;
  // Palet kutusundan bu düğmeye basılınca sayı o anda yazılmaya başlar: düğme kapanırsa ilk dokunuş boşa giderdi. Pencere açılır,
  // onay sayı yazılıp plan yeniden okununca verilir.
  const onayDugmesi = (birincil: boolean) => yetki.onayla && onaysizlar.length > 0 && veri.surum !== null && (
    <Dugme tur={birincil ? 'birincil' : 'ikincil'} simge="check" disabled={komut.isPending || veri.onayEngelleri.length > 0} title={veri.onayEngelleri.join('\n') || 'İşi olan bütün araçları onaylar; tahmini saatler kaydedilir ve araçlar kilitlenir'}
      onClick={() => (paletYaziliyor || bekleyenSayisi > 0 || bilinmeyenSayisi > 0 ? setOnayUyarisi(true) : planiOnayla())}>{yoldaki > 0 ? 'Kalan araçları onayla' : 'Planı onayla'}</Dugme>
  );
  // Adımın asıl eylemi: araçlar boşken otomatik dağıt, havuzda iş varken havuzu yerleştir, sonra planı onayla. Tek birincil (2155-9 a).
  const yerlestirilebilir = duzenlenebilir && veri.haritaVar && veri.isler.length > 0;
  const adimEylemleri = gunKilitli || acikAdim === 'teslim' || (onayli && bekleyenSayisi === 0) ? null : (
    <span className="tc-sevkiyat-adim-eylemleri">
      {yetki.planYaz && !planKurulu && veri.isler.length > 0 && (
        <Dugme tur={bosGun ? 'ikincil' : 'birincil'} simge="bolt" disabled={!yerlestirilebilir} yukleniyor={komut.isPending && komut.variables?.tur === 'dagit'} onClick={() => dagit('dagit')}
          title="Kilitli araçlar dışında bütün işleri seçili önceliğe göre araçlara baştan dağıtır">Otomatik dağıt</Dugme>
      )}
      {yetki.planYaz && planKurulu && bekleyenSayisi > 0 && (
        <Dugme tur="birincil" simge="bolt" disabled={!yerlestirilebilir} yukleniyor={komut.isPending && komut.variables?.tur === 'yerlestir'} onClick={() => dagit('yerlestir')}
          title="Araçlara verilmiş işlere dokunmadan havuzdaki işleri en uygun araca ve sıraya koyar">Havuzu yerleştir</Dugme>
      )}
      {planKurulu && onayDugmesi(!(yetki.planYaz && bekleyenSayisi > 0))}
    </span>
  );
  const dagitimMenusu: MenuOgesi[] = [
    { anahtar: 'dagit', baslik: 'Otomatik dağıt (baştan)', simge: 'bolt', pasif: !yerlestirilebilir, sec: () => dagit('dagit') },
    ...AMACLAR.map((a): MenuOgesi => ({ anahtar: `amac-${a}`, baslik: `Öncelik: ${AMAC_ADI[a]}${a === amac ? ' ✓' : farklar?.[a] ? ` (${farklar[a]})` : ''}`, simge: a === 'sure' ? 'clock' : a === 'mesafe' ? 'route' : 'lira', sec: () => amacDegistir(a) })),
    { anahtar: 'geri', baslik: geri.length ? `Geri al: ${geri[geri.length - 1]!.etiket}` : 'Geri al', simge: 'back', pasif: !geri.length, sec: () => gecmistenDon('geri') },
    { anahtar: 'ileri', baslik: ileri.length ? `Yinele: ${ileri[ileri.length - 1]!.etiket}` : 'Yinele', simge: 'rotate', pasif: !ileri.length, sec: () => gecmistenDon('ileri') },
    { anahtar: 'bosalt', baslik: 'Araçları boşalt', simge: 'trash', ton: 'tehlike', pasif: !veri.rotalar.some((r) => !r.kilitli && r.ogeler.length),
      sec: () => kaydet(kilitsizleriBosalt(plandakiRotalar(veri)), 'Boşaltma') },
  ];

  return (
    <div className="tc-sevkiyat">
      <div className="tc-sevkiyat-ust">
        <div className="tc-sevkiyat-tarih-gezgini" role="group" aria-label="Plan günü">
          <Dugme aria-label="Önceki gün" title="Önceki gün" onClick={() => setAdres({ tarih: gunKaydir(tarih, -1) })}>‹</Dugme>
          <input className="tc-sevkiyat-kutu tc-sevkiyat-tarih-kutusu" type="date" aria-label="Tarih" value={tarih} onChange={(e) => e.target.value && setAdres({ tarih: e.target.value })} />
          <Dugme aria-label="Sonraki gün" title="Sonraki gün" onClick={() => setAdres({ tarih: gunKaydir(tarih, 1) })}>›</Dugme>
          {tarih !== bugun() && <Dugme onClick={() => setAdres({ tarih: bugun() })}>Bugün</Dugme>}
          <span className="tc-sevkiyat-ince">{GUN_TIPI_ADI[veri.gunTipi]}</span>
          {onayli ? <Rozet ton="tamam">Onaylı</Rozet> : onayliIsler.length > 0 ? <Rozet ton="bilgi">{onayliIsler.length}/{onayliIsler.length + onaysizlar.length} araç onaylı</Rozet> : <Rozet ton="pasif">Taslak</Rozet>}
        </div>
        <div className="tc-sevkiyat-eylemler">
          {yetki.isYaz && !gunKilitli && <Dugme simge="plus" onClick={() => setForm({ is: null })}>Yeni iş</Dugme>}
          {yetki.onayla && gunKilitli && (
            <Dugme simge="lock" disabled={komut.isPending || veri.sonuclar.length > 0 || yoldakiVar(veri)} title={veri.sonuclar.length ? 'Teslim sonucu girilmiş plan onaydan çıkarılamaz; önce sonuçları geri alın.' : yoldakiVar(veri) ? YOLDAKI_VAR : 'Planı yeniden düzenlenebilir yapar'} onClick={() => gonder({ tur: 'onayi-kaldir', govde: { surum: veri.surum! } }, () => 'Onay kaldırıldı; plan yeniden düzenlenebilir.')}>Onayı kaldır</Dugme>
          )}
        </div>
      </div>

      <section className="tc-sevkiyat-akis" aria-label="Sevkiyat adımları">
        <ol className="tc-sevkiyat-adimlar">
          {adimlar.map((a, i) => (
            <li key={a.anahtar} data-durum={a.durum} data-acik={a.anahtar === acikAdim || undefined} aria-current={a.anahtar === acikAdim ? 'step' : undefined}>
              <button type="button" onClick={() => adimSec(a.anahtar)} aria-label={`${i + 1}. ${a.baslik}: ${a.alt}${a.durum === 'tamam' ? ' (tamam)' : ''}`}>
                <span className="tc-sevkiyat-adim-no" aria-hidden="true">{a.durum === 'tamam' ? <Simge ad="check" boyut="k" /> : i + 1}</span>
                <span><b>{a.baslik}</b><small>{a.alt}</small></span>
              </button>
            </li>
          ))}
        </ol>
        <p className="tc-sevkiyat-adim" data-ton={adim.ton} role="status">
          <Simge ad={adim.ton === 'tamam' ? 'check' : adim.ton === 'uyari' ? 'alert' : 'next'} />
          <span>{adim.metin}</span>
          {adim.baglanti && <Link className="tc-sevkiyat-baglanti-yazisi" to={adim.baglanti.yol}>{adim.baglanti.metin}</Link>}
          {planEkrani && adimEylemleri}
        </p>
        {!onayli && (acikAdim === 'dagit' || acikAdim === 'onay') && veri.surum !== null && engelListesi.length > 0 && yetki.onayla && (
          <ul className="tc-sevkiyat-engeller" aria-label="Onay engelleri">{engelListesi.map((e) => <li key={e}>{e}</li>)}</ul>
        )}
      </section>

      <OnayPenceresi acik={onayUyarisi} baslik={bekleyenSayisi > 0 ? 'Bekleyen işlerle onaylansın mı?' : 'Plan onaylansın mı?'} onayMetni={bekleyenSayisi > 0 || bilinmeyenSayisi > 0 ? 'Yine de onayla' : 'Onayla'} yukleniyor={komut.isPending || paletYaziliyor}
        vazgec={() => setOnayUyarisi(false)} onayla={() => { setOnayUyarisi(false); planiOnayla(); }}>
        {bekleyenSayisi > 0 && <p><b>{bekleyenSayisi} iş</b> hiçbir araca yerleşmedi; onaylanan araçlara eklenmez, sonradan boş ya da onaysız araca verilebilir.</p>}
        {paletYaziliyor ? <p>Palet sayısı yazılıyor.</p> : bilinmeyenSayisi > 0 ? <p>{yukuBilinmeyenMetni(bilinmeyenSayisi)}.</p> : bekleyenSayisi === 0 && <p>Onaylanan araçlar kilitlenir; onay araç araç kaldırılabilir.</p>}
      </OnayPenceresi>
      <OnayPenceresi acik={iptalOnayi !== null} baslik="İş iptal edilsin mi?" onayMetni="İptal et" tehlikeli yukleniyor={isKomutu.isPending} vazgec={() => setIptalOnayi(null)}
        onayla={() => {
          if (!iptalOnayi) return;
          isKomutu.mutate({ tur: 'iptal-et', id: iptalOnayi.id }, {
            onSuccess: (c) => { bildir('tamam', 'İş iptal edildi.'); stokUyarilari(c.uyarilar); setIptalOnayi(null); },
            onError: (h) => { bildir('hata', hataIletisi(h, 'İş iptal edilemedi')); setIptalOnayi(null); },
          });
        }}>
        <p><b>{iptalOnayi ? isBasligi(iptalOnayi, noktalar) : ''}</b> işi plandan ve sevkiyat havuzundan çıkar.</p>
      </OnayPenceresi>
      <Pencere acik={yapilamadi !== null} kapat={() => setYapilamadi(null)} baslik="Yapılamadı"
        alt={<><Dugme onClick={() => setYapilamadi(null)}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={isKomutu.isPending}
          onClick={() => { if (yapilamadi) durumGonder(yapilamadi.is, 'yapilamadi', yapilamadi.not.trim() || null); }}>Yapılamadı olarak işaretle</Dugme></>}>
        <p><b>{yapilamadi ? isBasligi(yapilamadi.is, noktalar) : ''}</b> bu sefer yapılamadı olarak işaretlenir ve havuza döner; bugün başka araca verilebilir.{yapilamadi !== null && yapilamadi.is.tur !== 'teslimat' && ' Malı gelmişse iş kapanır.'}</p>
        <CokSatir etiket="Neden (isteğe bağlı)" maxLength={400} value={yapilamadi?.not ?? ''} placeholder="Ör. müşteri kapalı, yük hazır değil"
          onChange={(e) => setYapilamadi((x) => (x ? { ...x, not: e.target.value } : x))} />
      </Pencere>
      {form && <IsFormu key={form.is?.id ?? (form.bekleyen ? `bekleyen-${String(form.bekleyen.id)}` : 'yeni')} is={form.is} bekleyen={form.bekleyen ?? null} kalemler={form.is === null ? undefined : kalemler.get(form.is.id)} durakPaletiGecerli={form.is !== null && durakPaletiGecerliMi(form.is, aracYukleri(veri, isler))} tarih={tarih} noktalar={veri.noktalar} araclar={veri.araclar} kapat={() => setForm(null)} />}

      {acikAdim === 'dagit' && !gunKilitli && sevkeHazir > 0 && (
        <details className="tc-sevkiyat-plana-alinacak" open={eskiHazirla || toplamIs === 0 || undefined}>
          <summary>
            <Simge ad="layers" boyut="k" /><b>Plana alınacak</b> <span className="mono">{sevkeHazir}</span>
            <span className="tc-sevkiyat-ince">Sevke hazır kayıtlar: seçip bu güne ekleyin, sonra araca verin.</span>
          </summary>
          <HazirlaAdimi tarih={tarih} isYazabilir={yetki.isYaz} iseCevir={(b) => setForm({ is: null, bekleyen: b })} />
        </details>
      )}
      {acikAdim === 'yukle' && (
        <YukleAdimi veri={veri} isler={isler} noktalar={noktalar} kalemler={kalemler} onayli={yoldaki > 0} isYazabilir={yetki.isYaz}
          aracsiz={(gunSatirlari ?? []).filter((k) => k.tasima === 'firma' && (k.asama === 'depoda' || k.asama === 'tamamlandi'))} />
      )}
      {planEkrani && <section className="tc-sevkiyat-liste" aria-label="Sevkiyat listesi">
        <header className="tc-sevkiyat-liste-baslik">
          <p className="tc-sevkiyat-toplamlar">
            <span><b>{yerlesen}</b>/{toplamIs} iş yerleşti</span>
            <span><b>{kullanilan}</b>/{veri.araclar.length} araç</span>
            {toplam && yerlesen > 0 && <span><b>{rotaKilometresi({ kilometre: toplam.kilometre, yaklasik: yaklasikMi(veri) })}</b></span>}
            {toplam && yerlesen > 0 && <span><b>{sureMetni(toplam.toplamDakika)}</b> (sürüş {sureMetni(toplam.surusDakika)})</span>}
            {toplam && yerlesen > 0 && toplam.maliyet !== null && <span><b>{yaklasikMi(veri) ? '~' : ''}{paraMetni(toplam.maliyet)}</b></span>}
          </p>
          <div className="tc-sevkiyat-satir">
            <Dugme simge="pin" aria-pressed={haritaAcik} onClick={() => setHaritaAcik(!haritaAcik)}>{haritaAcik ? 'Haritayı gizle' : 'Harita'}</Dugme>
            {yetki.planYaz && !gunKilitli && acikAdim !== 'teslim' && <>
              <span className="tc-sevkiyat-ince tc-sevkiyat-oncelik-yazisi">Öncelik: <b>{AMAC_ADI[amac]}</b></span>
              <Menu etiket="Dağıtım ayarları" metin="Dağıtım" simge="gear" pasif={!duzenlenebilir} ogeler={dagitimMenusu} />
            </>}
          </div>
        </header>
        {haritaAcik && (
          <HaritaPaneli tarih={tarih} dakika={trafikDakikasi} cizgiler={harita.cizgiler} isaretler={harita.isaretler}
            noktalar={veri.noktalar.filter((n) => n.aktif && n.tur !== 'fabrika')} fabrika={veri.fabrika} sigdirma={harita.sigdirma} onIsaret={isaretSecildi} trafikAcikBaslar={false}
            aciklama={<span className="tc-sevkiyat-lejant"><i data-isaret="birak" />bırak<i data-isaret="al" />al<i data-isaret="bekleyen" />atanmamış</span>} />
        )}
        {bosGun && (
          <div className="tc-sevkiyat-bos">
            <p>Bu gün için sevkiyat yok.</p>
            {yetki.isYaz && <Dugme tur="birincil" simge="plus" onClick={() => setForm({ is: null })}>İlk işi ekle</Dugme>}
          </div>
        )}
        {sutunlar.length > 1 && <div className="tc-sevkiyat-sutun-sekmeleri"><Sekmeler etiket="Gösterilen sütun" sekmeler={sutunlar} secili={acikSutun} sec={setSutun} /></div>}
        <div className="tc-sevkiyat-sutunlar">
          {havuzSutunu && (
            <div className="tc-sevkiyat-sutun" data-gizli={acikSutun !== 'havuz' || undefined}>
              <BekleyenIsler plan={veri} isler={isler} noktalar={noktalar} araclar={veri.araclar} duzenlenebilir={duzenlenebilir} isYazabilir={yetki.isYaz} durumDegistir={islemler.durumDegistir}
                vurgulu={vurgulu?.startsWith('bek|') ? Number(vurgulu.slice(4)) : null}
                yerlestir={null}
                aracaEkle={(isId, aracId) => isiTasiKomutu(isId, aracId)} bekleyeneAl={(isId) => isiTasiKomutu(isId, null)}
                duzenle={islemler.duzenle} iptalEt={islemler.iptalEt} tetik={tetik} />
            </div>
          )}
          {veri.araclar.map((a) => (
            <div key={a.id} className="tc-sevkiyat-sutun" data-gizli={acikSutun !== `arac-${a.id}` || undefined}
              data-bos={!veri.rotalar.some((r) => r.aracId === a.id && r.ogeler.length > 0) || undefined}>
              <AracRotasi arac={a} renk={renkler.get(a.id) ?? 1} rota={veri.rotalar.find((r) => r.aracId === a.id)} secili={secili === a.id} vurgulu={vurgulu}
                isler={isler} noktalar={noktalar} kalemler={kalemler} araclar={veri.araclar} kapali={kapali} duzenlenebilir={duzenlenebilir && !aracOnayliMi(veri, a.id)}
                isYazabilir={yetki.isYaz && !aracOnayliMi(veri, a.id)} tarih={tarih} amac={amac} sonuclar={aracOnayliMi(veri, a.id) ? sonucHaritasi(a.id) : null}
                sonucYazabilir={yetki.isYaz && !ileriTarihli && (gunKilitli || veri.rotalar.some((r) => r.aracId === a.id && r.yolaCikis !== null))} tetik={tetik} sefer={<SeferSatiri satirdaSonuc veri={veri} arac={a} kapali={komut.isPending || paletYaziliyor} />}
                islem={{
                  ...islemler,
                  sec: () => setSecili(secili === a.id ? null : a.id),
                  kilit: () => kaydet(kilitDegistir(plandakiRotalar(veri), a.id), `${a.ad} kilidi`),
                  isiTasi: isiTasiKomutu,
                  siraDegistir: (eski, yeni) => kaydet(ogeyiTasi(plandakiRotalar(veri), a.id, eski, yeni), `${a.ad} sırası`),
                  araDonusEkle: (sira) => kaydet(araDonusEkle(plandakiRotalar(veri), a.id, sira), 'Ara dönüş eklendi'),
                  araDonusSil: (sira) => kaydet(ogeyiSil(plandakiRotalar(veri), a.id, sira), 'Ara dönüş kaldırıldı'),
                }} />
            </div>
          ))}
        </div>
        {!veri.araclar.length && <p className="tc-sevkiyat-bos">{yetki.tanimYaz ? 'Aktif araç yok. Araçlar bölümünden ekleyin.' : 'Aktif araç yok.'}</p>}
      </section>}
    </div>
  );
}

type AdimDurumu = 'tamam' | 'aktif' | 'bekliyor';
export const AKIS_ADIMLARI = ['dagit', 'onay', 'yukle', 'teslim'] as const;
export type AkisAdimi = (typeof AKIS_ADIMLARI)[number];
// Kapanan (iptal edilen) iş rotada yoktur ama sonucu kayıttadır; sayılsaydı yoldaki başka işin yerine geçerdi.
const rotadakiSonuclar = (veri: GunPlaniCevabi): number => {
  const rotada = new Set(veri.rotalar.flatMap((r) => r.ogeler.flatMap((o) => ('isId' in o ? [`${String(r.aracId)}|${String(o.isId)}`] : []))));
  return veri.sonuclar.filter((s) => rotada.has(`${String(s.aracId)}|${String(s.isId)}`)).length;
};
interface YukOzeti { cikis: number; hazirDegil: number; irsaliye: number; liste: number }
// Sevkiyatın akışı (3348 a, 4316): sevke hazır kayıt güne eklenir (Araca ver adımındaki kısa liste ya da hafta şeridi), araçlara dağıtılır, onaylanır (kalemler depoya düşer), yüklenir
// (son çıkış, irsaliye no), duraklar teslim edilir ya da havuza döner.
function akisAdimlari(d: { veri: GunPlaniCevabi; onayli: boolean; yoldaki: number; yerlesen: number; uyariSayisi: number; sevkeHazir: number; yuk: YukOzeti }): { anahtar: AkisAdimi; baslik: string; alt: string; durum: AdimDurumu }[] {
  const { veri } = d, bekleyen = veri.bekleyen.length, toplam = d.yerlesen + bekleyen;
  const sorunsuz = d.uyariSayisi === 0 && veri.onayEngelleri.length === 0;
  const { yoldaki } = d, onayliVar = yoldaki > 0, sonuclanan = rotadakiSonuclar(veri);
  const yuklendi = onayliVar && d.yuk.cikis === 0 && d.yuk.hazirDegil === 0 && d.yuk.irsaliye === 0 && d.yuk.liste === 0;
  return [
    {
      anahtar: 'dagit', baslik: 'Araca ver',
      alt: toplam ? `${d.yerlesen}/${toplam} araçta` : d.sevkeHazir ? `${d.sevkeHazir} plana alınacak` : 'elle ya da otomatik',
      durum: d.onayli ? 'tamam' : (toplam && bekleyen > 0) || (!toplam && d.sevkeHazir > 0) ? 'aktif' : toplam ? 'tamam' : 'bekliyor',
    },
    {
      anahtar: 'onay', baslik: 'Onayla',
      alt: d.onayli ? 'onaylandı' : d.yerlesen === 0 ? 'rota yok' : d.uyariSayisi ? `${d.uyariSayisi} uyarı` : veri.onayEngelleri.length ? 'onay engeli' : d.yoldaki > 0 ? `${String(onaysizDolular(veri).length)} araç bekliyor` : 'onay bekliyor',
      durum: d.onayli ? 'tamam' : d.yerlesen > 0 && (bekleyen === 0 || !sorunsuz) ? 'aktif' : 'bekliyor',
    },
    {
      anahtar: 'yukle', baslik: 'Yükle',
      alt: !onayliVar ? 'onaydan sonra' : yuklendi ? 'araçlar hazır' : [d.yuk.cikis ? `${d.yuk.cikis} çıkış` : '', d.yuk.hazirDegil ? `${d.yuk.hazirDegil} hazır değil` : '', d.yuk.irsaliye ? `${d.yuk.irsaliye} irsaliye eksik` : '', d.yuk.liste ? `${d.yuk.liste} kontrol listesi` : ''].filter(Boolean).join(' · '),
      durum: !onayliVar ? 'bekliyor' : yuklendi ? 'tamam' : 'aktif',
    },
    {
      anahtar: 'teslim', baslik: 'Teslim', alt: onayliVar ? `${sonuclanan}/${yoldaki} sonuçlandı` : 'onaydan sonra',
      durum: !onayliVar ? 'bekliyor' : sonuclanan >= yoldaki ? 'tamam' : yuklendi ? 'aktif' : 'bekliyor',
    },
  ];
}
// Adım seçilmediyse planın durumundan sıradaki adım açılır.
export function varsayilanAdim(d: { veri: GunPlaniCevabi; onayli: boolean; yerlesen: number; sevkeHazir: number; yuk: YukOzeti }): AkisAdimi {
  if (d.onayli) return d.yuk.cikis || d.yuk.hazirDegil || d.yuk.irsaliye || d.yuk.liste ? 'yukle' : 'teslim';
  return !d.yerlesen || d.veri.bekleyen.length ? 'dagit' : 'onay';
}

// Ekranın tek cümlelik yol göstericisi: plan hangi durumda, sıradaki iş ne. Yazma yetkisi olmayana yalnız durum söylenir.
function siradakiAdim(d: {
  veri: GunPlaniCevabi; onayli: boolean; yoldaki: number; cikmayan: number; yerlesen: number; uyariSayisi: number; planYaz: boolean; onaylayabilir: boolean; isYaz: boolean; ayarYaz: boolean; tarih: string; sevkeHazir: number; bilinmeyenSayisi: number;
}): { metin: string; ton: 'tamam' | 'uyari' | 'bilgi'; baglanti?: { yol: string; metin: string } } {
  const { veri } = d, bekleyen = veri.bekleyen.length;
  // İleri tarihli onaylı planda araç henüz yola çıkmamıştır; sonuç planın gününde girilir (sunucu da reddeder).
  if (d.onayli && d.tarih > bugun()) return { ton: 'bilgi', metin: `Araçlar onaylandı; ${gunAdi(d.tarih)} yola çıkacaklar. Teslim sonuçları o gün girilir.` };
  if (d.onayli) {
    if (d.cikmayan > 0) return { ton: 'bilgi', metin: `${d.cikmayan} araç yola çıkmadı. Araç çıkınca “Yola çıktı” ile işaretleyin; teslim sonuçları ondan sonra girilir.` };
    const acik = d.yoldaki - rotadakiSonuclar(veri);
    return acik > 0
      ? { ton: 'bilgi', metin: `Araçlar yolda: ${acik} iş sonuç bekliyor. Teslim edileni “Teslim edildi” (alımda “Alındı”) ile, edilemeyeni “Yapılamadı” ile işaretleyin; yapılamayan iş havuza döner.` }
      : { ton: 'tamam', metin: 'Bütün duraklar sonuçlandı. Yapılamayan ve havuzda kalan işler onaysız bir araca verilebilir; verilmezse ertesi güne geçer.' };
  }
  if (!veri.bekleyen.length && !d.yerlesen) {
    if (d.sevkeHazir && d.isYaz) return { ton: 'bilgi', metin: `Bu günde iş yok; ${d.sevkeHazir} kayıt plana alınacak. Aşağıdaki listeden seçip bu güne ekleyin, sonra araca verin.` };
    return { ton: 'bilgi', metin: d.isYaz ? 'Bu gün için sevkiyat yok. “Yeni iş” ile teslimat ya da alım ekleyin.' : 'Bu gün için sevkiyat yok.' };
  }
  // Sunucu fabrikasız günde harita paketini hiç açmaz (haritaVar false); asıl eksik fabrikadır, harita değil.
  if (!veri.fabrika) {
    return {
      ton: 'uyari', metin: `Fabrikanın konumu girilmemiş: rotalar fabrikadan çıkar. Konum girilene kadar işleri araçlara elle verebilirsiniz; saat hesabı, otomatik dağıtma ve onay kapalı.${d.ayarYaz ? '' : ' Konumu Sistem Ayarları’ndan yönetici girer; yöneticiden isteyin.'}`,
      ...(d.ayarYaz ? { baglanti: { yol: '/ayarlar?bolum=firma&konu=firma-bilgileri', metin: 'Sistem Ayarları’nda firma konumunu gir' } } : {}),
    };
  }
  if (!veri.haritaVar) return { ton: 'uyari', metin: 'Harita paketi yüklü değil: işleri araçlara elle verebilirsiniz; saat hesabı, otomatik dağıtma ve onay kapalı.' };
  if (!d.planYaz) return bekleyen ? { ton: 'uyari', metin: `${bekleyen} iş henüz bir araca verilmedi.` } : { ton: 'bilgi', metin: 'Plan taslak; onay bekliyor.' };
  if (d.yerlesen === 0) return { ton: 'bilgi', metin: `Havuzda ${bekleyen} iş var. “Otomatik dağıt” ile hepsini dağıtın ya da işin “Araç seç…” kutusundan verin.` };
  if (bekleyen) return { ton: 'uyari', metin: `Havuzda ${bekleyen} iş kaldı. “Havuzu yerleştir” ile yeniden deneyin ya da işin “Araç seç…” kutusundan verin; kalan iş ertesi güne geçer.` };
  if (d.uyariSayisi) return { ton: 'uyari', metin: `Rotalarda ${d.uyariSayisi} uyarı var; kırmızı satırlara bakın. Sırayı ⋯ menüsünden ya da sürükleyerek değiştirebilirsiniz.` };
  if (veri.onayEngelleri.length) return { ton: 'uyari', metin: 'Onay engeli var; aşağıdaki listeye bakın.' };
  // Yükü bilinmeyen kalem varken "kurallara uygun" denmez: kapasite onlarsız denetlenmiştir. Onay yine açıktır.
  if (d.bilinmeyenSayisi) return { ton: 'bilgi', metin: `Bütün işler araçta; ${yukuBilinmeyenMetni(d.bilinmeyenSayisi)}.${d.onaylayabilir ? ' Paleti durağın satırından, ağırlığı işin formundan girebilir ya da böyle onaylayabilirsiniz.' : ' Onay bekliyor.'}` };
  return { ton: 'tamam', metin: d.onaylayabilir ? 'Bütün işler araçta ve kurallara uygun. Kontrol edip “Planı onayla” ile kesinleştirin.' : 'Plan hazır ve kurallara uygun; onay bekliyor.' };
}
