import { useRef, useState, type ReactNode } from 'react';
import type { ParametreDegeri, ParametreDegerleri, SartnameParametresiSatiri } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, Girdi, IsaretKutusu, Secim, Simge } from '../../../../ortak/arayuz/index.ts';
import { hataliAlanaGit } from '../../../uretim-emirleri/disari.ts';
import { sayiOku } from '../sartnameler/kurallar.ts';
import { useSartname, useSartnameler } from '../sartnameler/veri.ts';
import type { RrDurumu } from '../veri.ts';
import { sureMetni } from './kurallar.ts';

// Rework adımının alanları: planlamanın doldurduğu boş adım ile onayladığı öneri aynı alanlarla yazılır. Şablon, tekrar işleme
// kategorisinin (TKR) yürürlükteki şartnameleridir; "Diğer" şartnamesiz serbest addır.
const TEKRAR_KATEGORISI = 'TKR';
const DIGER = 'diger';
const SURE = /^\d{1,6}(\.\d{1,4})?$/;

// Kalitenin önerdiği ya da adıma önceden yazılmış iş; planlama değiştirebilir.
export interface OnerilenIs { sartnameId: number | null; operasyonTipiId: number | null; aciklama: string | null; ad?: string; ayarSuresiDk?: string | null; birimSureDk?: string | null }
export interface ReworkGirdisi {
  ad: string; operasyonTipiId: string; kaynak: { tur: 'fason' | 'makine'; id: string } | null;
  ayarSuresiDk: string | null; birimSureDk: string | null; terminGun: string; aciklama: string;
  sartname: { sartnameId: number; degerler: ParametreDegerleri } | null;
}

interface Form {
  sablon: string;
  // null: elle yazılmadı; şablonun, o da yoksa operasyonun adı geçer.
  ad: string | null;
  opId: string;
  kaynak: 'ic' | 'fason';
  makineId: string;
  firmaId: string;
  ayar: string;
  birim: string;
  termin: string;
  aciklama: string;
  degerler: Record<string, string | boolean | string[]>;
}
// "5.00" ekranda 5, "2.50" 2,5 okunur.
const sureYazisi = (s: string | null | undefined): string => (s === null || s === undefined ? '' : String(Number(s)).replace('.', ','));
const ilkForm = (o: OnerilenIs | null): Form => ({
  sablon: o === null || o.sartnameId === null ? '' : String(o.sartnameId), ad: o?.ad ?? null, opId: o === null || o.operasyonTipiId === null ? '' : String(o.operasyonTipiId),
  kaynak: 'ic', makineId: '', firmaId: '', ayar: sureYazisi(o?.ayarSuresiDk), birim: sureYazisi(o?.birimSureDk), termin: '', aciklama: o?.aciklama ?? '', degerler: {},
});

// Ekrandaki ham alan şartname değerine çevrilir; boş alan null (sıfır uydurulmaz), okunamayan sayı undefined (gönderilmez).
export function parametreDegeri(p: Pick<SartnameParametresiSatiri, 'tur'>, ham: string | boolean | string[] | undefined): ParametreDegeri | undefined {
  if (ham === undefined) return null;
  if (p.tur === 'evet') return typeof ham === 'boolean' ? ham : null;
  if (p.tur === 'coklu') return Array.isArray(ham) && ham.length ? ham : null;
  if (typeof ham !== 'string') return undefined;
  if (p.tur === 'sayi') return sayiOku(ham);
  if (p.tur === 'aralik') {
    const [a, u] = ham.split('|').map((x) => sayiOku(x));
    if (a === null && u === null) return null;
    return a === undefined || u === undefined || a === null || u === null ? undefined : [a, u];
  }
  return ham.trim() === '' ? null : ham.trim();
}

// Alanlar çizilir, `topla` eksik ya da okunamayan alanı kendi yerinde yazıp o alana gider ve null döner.
export function useReworkFormu(d: RrDurumu, oneri: OnerilenIs | null = null): { alanlar: ReactNode; topla: () => ReworkGirdisi | null; sifirla: () => void } {
  const kok = useRef<HTMLDivElement>(null);
  const [f, setF] = useState<Form>(() => ilkForm(oneri));
  const [hatalar, setHatalar] = useState<Readonly<Record<string, string>>>({});
  const liste = useSartnameler();
  const tkr = liste.data?.kategoriler.find((k) => k.kod === TEKRAR_KATEGORISI) ?? null;
  const sablonlar = (liste.data?.sartnameler ?? []).filter((s) => s.kategoriId === tkr?.id && s.aktif && s.yururlukteSurumNo !== null);
  const secili = sablonlar.find((s) => String(s.id) === f.sablon) ?? null;
  const sablonSecili = f.sablon !== '' && f.sablon !== DIGER;
  const kalkmis = liste.isSuccess && sablonSecili && secili === null;
  const sartname = useSartname(secili?.id ?? null);
  const surum = sartname.data?.sartname.surumler.find((s) => s.durum === 'yururlukte') ?? null;
  const parametreler = surum?.parametreler.filter((p) => p.adimdaDegisir) ?? [];
  const kapsamUyumsuz = secili !== null && secili.kapsam !== 'ikisi' && (secili.kapsam === 'fason') !== (f.kaynak === 'fason');
  const ad = f.ad ?? secili?.ad ?? '';
  const yaz = (k: Partial<Form>) => { setF((x) => ({ ...x, ...k })); setHatalar({}); };

  const topla = (): ReworkGirdisi | null => {
    const h: Record<string, string> = {};
    const op = d.opdefs?.find((x) => x.id === f.opId);
    if (op === undefined) h['op'] = 'Operasyonu seçin.';
    // Seçili şablonun değerleri görülmeden gönderilirse adım şartnamesiz açılırdı.
    if (sablonSecili && (kalkmis || !liste.isSuccess || !sartname.isSuccess)) h['sablon'] = kalkmis ? 'Şablonu seçin.' : 'Şablonun değerleri okunamadı; yeniden deneyin ya da “Diğer” seçin.';
    const fason = f.kaynak === 'fason';
    const ayar = fason ? null : sureMetni(f.ayar);
    const birim = fason ? null : sureMetni(f.birim);
    if (ayar !== null && !SURE.test(ayar)) h['ayar'] = 'Dakikayı sayı olarak yazın.';
    if (birim !== null && !SURE.test(birim)) h['birim'] = 'Dakikayı sayı olarak yazın.';
    const termin = fason ? f.termin.trim() : '';
    if (termin !== '' && !(/^\d{1,3}$/.test(termin) && Number(termin) >= 1 && Number(termin) <= 365)) h['termin'] = 'Termin 1-365 gün olmalı.';
    const degerler: ParametreDegerleri = {};
    for (const p of parametreler) {
      const v = parametreDegeri(p, f.degerler[p.anahtar]);
      if (v === undefined) h[`p-${p.anahtar}`] = 'Sayı olarak girin.';
      else degerler[p.anahtar] = v;
    }
    setHatalar(h);
    if (op === undefined || Object.keys(h).length > 0) {
      if (h['sablon'] !== undefined && liste.isError) void liste.refetch();
      if (h['sablon'] !== undefined && sartname.isError) void sartname.refetch();
      hataliAlanaGit(kok.current);
      return null;
    }
    const kaynakId = fason ? f.firmaId : f.makineId;
    return {
      ad: ad.trim() || op.name, operasyonTipiId: f.opId, kaynak: kaynakId === '' ? null : { tur: fason ? 'fason' : 'makine', id: kaynakId },
      ayarSuresiDk: ayar, birimSureDk: birim, terminGun: termin, aciklama: f.aciklama, sartname: secili === null ? null : { sartnameId: secili.id, degerler },
    };
  };

  const makineler = (d.machines ?? []).filter((m) => m.aktif).map((m) => ({ deger: m.id, baslik: `${m.code} ${m.name}` }));
  const firmalar = (d.fasonFirms ?? []).map((x) => ({ deger: x.id, baslik: x.code ? `${x.code} ${x.name}` : x.name }));
  const operasyonlar = (d.opdefs ?? []).filter((o) => o.aktif || o.id === f.opId).map((o) => ({ deger: o.id, baslik: `${o.abbr ?? o.code} ${o.name}` }));
  const alanlar = (
    <div ref={kok} className="tc-rr3-bolme" role="group" aria-label="Rework adımı">
      {kalkmis && <p className="tc-rr3-uyari" role="status"><Simge ad="alert" boyut="k" />Önerilen rework şablonu artık yürürlükte değil; başka şablon ya da “Diğer” seçin.</p>}
      <div className="tc-rr3-secici" role="group" aria-label="Rework şablonu" tabIndex={-1} aria-invalid={hatalar['sablon'] === undefined ? undefined : true}>
        {sablonlar.map((s) => (
          <Dugme key={s.id} aria-pressed={f.sablon === String(s.id)} onClick={() => { yaz({ sablon: String(s.id), ad: null, degerler: {} }); }}>
            {s.kod} {s.ad}
          </Dugme>
        ))}
        <Dugme aria-pressed={f.sablon === DIGER} onClick={() => { yaz({ sablon: DIGER, degerler: {} }); }}>Diğer</Dugme>
      </div>
      {hatalar['sablon'] !== undefined && <p className="tc-rr3-uyari" role="alert"><Simge ad="alert" boyut="k" />{hatalar['sablon']}</p>}
      {liste.isSuccess && sablonlar.length === 0 && (
        <p className="tc-rr3-ipucu">Tekrar işleme kategorisinde yürürlükte şartname yok; adı elle yazın.</p>
      )}
      <div className="tc-rr3-satir">
        <Secim etiket="Operasyon" required bosSecenek="Seçin" hata={hatalar['op']} secenekler={operasyonlar} value={f.opId} onChange={(o) => { yaz({ opId: o.target.value }); }} />
        <Girdi etiket="Adımın adı" placeholder="Boşsa operasyon adı" value={ad} onChange={(o) => { yaz({ ad: o.target.value }); }} />
      </div>
      <div className="tc-rr3-secici" role="group" aria-label="Nerede yapılır">
        <Dugme simge="building" aria-pressed={f.kaynak === 'ic'} onClick={() => { yaz({ kaynak: 'ic' }); }}>İç</Dugme>
        <Dugme simge="truck" aria-pressed={f.kaynak === 'fason'} onClick={() => { yaz({ kaynak: 'fason' }); }}>Fason</Dugme>
      </div>
      {f.kaynak === 'ic' ? (
        <div className="tc-rr3-satir">
          <Secim etiket="Makine" bosSecenek="Seçilmedi" secenekler={makineler} value={f.makineId} onChange={(o) => { yaz({ makineId: o.target.value }); }} />
          <Girdi etiket="Hazırlık dk" inputMode="decimal" hata={hatalar['ayar']} value={f.ayar} onChange={(o) => { yaz({ ayar: o.target.value }); }} />
          <Girdi etiket="Birim dk" inputMode="decimal" hata={hatalar['birim']} value={f.birim} onChange={(o) => { yaz({ birim: o.target.value }); }} />
        </div>
      ) : (
        <div className="tc-rr3-satir">
          <Secim etiket="Firma" bosSecenek="Seçilmedi" secenekler={firmalar} value={f.firmaId} onChange={(o) => { yaz({ firmaId: o.target.value }); }} />
          <Girdi etiket="Termin gün" inputMode="numeric" ipucu="Boş bırakılırsa 7 gün." hata={hatalar['termin']} value={f.termin} onChange={(o) => { yaz({ termin: o.target.value }); }} />
        </div>
      )}
      {parametreler.length > 0 && (
        <div className="tc-rr3-ek" role="group" aria-label="Şartname değerleri">
          <h4>{secili ? `${secili.kod} değerleri` : 'Şartname değerleri'}</h4>
          <div className="tc-rr3-satir">
            {parametreler.map((p) => (
              <ParametreAlani key={p.anahtar} p={p} deger={f.degerler[p.anahtar]} hata={hatalar[`p-${p.anahtar}`]} yaz={(v) => { yaz({ degerler: { ...f.degerler, [p.anahtar]: v } }); }} />
            ))}
          </div>
        </div>
      )}
      <Girdi etiket="Açıklama" ipucu="Operatör terminalde görür." maxLength={300} value={f.aciklama} onChange={(o) => { yaz({ aciklama: o.target.value }); }} />
      {kapsamUyumsuz && (
        <p className="tc-rr3-uyari" role="status"><Simge ad="alert" boyut="k" />Bu şartname {secili.kapsam === 'fason' ? 'yalnız fason' : 'yalnız iç'} adımda kullanılır.</p>
      )}
      <p className="tc-rr3-ipucu">
        Kaynak seçilmezse adım atanmamış kalır ve plana girmez. Kol, bu adım ve tekrarı bitmeden ana partiye katılmaz; ana parti katılma
        adımında kolu bekler.
      </p>
    </div>
  );
  return { alanlar, topla, sifirla: () => { setF(ilkForm(oneri)); setHatalar({}); } };
}

function ParametreAlani({ p, deger, hata, yaz }: {
  p: SartnameParametresiSatiri; deger: string | boolean | string[] | undefined; hata: string | undefined; yaz: (v: string | boolean | string[]) => void;
}) {
  const etiket = p.birim ? `${p.ad} (${p.birim})` : p.ad;
  const ipucu = p.ipucu ?? undefined;
  if (p.tur === 'evet') return <IsaretKutusu etiket={etiket} checked={deger === true} onChange={(o) => { yaz(o.target.checked); }} />;
  if (p.tur === 'secim') {
    return (
      <Secim etiket={etiket} ipucu={ipucu} required={p.zorunlu} bosSecenek="Seçin" secenekler={(p.secenekler ?? []).map((s) => ({ deger: s, baslik: s }))}
        value={typeof deger === 'string' ? deger : ''} onChange={(o) => { yaz(o.target.value); }} />
    );
  }
  if (p.tur === 'coklu') {
    const l = Array.isArray(deger) ? deger : [];
    return (
      <div role="group" aria-label={etiket}>
        {(p.secenekler ?? []).map((s) => (
          <IsaretKutusu key={s} etiket={s} checked={l.includes(s)} onChange={(o) => { yaz(o.target.checked ? [...l, s] : l.filter((x) => x !== s)); }} />
        ))}
      </div>
    );
  }
  if (p.tur === 'aralik') {
    const [a = '', u = ''] = typeof deger === 'string' ? deger.split('|') : [];
    return (
      <>
        <Girdi etiket={`${etiket} en az`} hata={hata} inputMode="decimal" required={p.zorunlu} value={a} onChange={(o) => { yaz(`${o.target.value}|${u}`); }} />
        <Girdi etiket={`${etiket} en çok`} inputMode="decimal" required={p.zorunlu} value={u} onChange={(o) => { yaz(`${a}|${o.target.value}`); }} />
      </>
    );
  }
  return (
    <Girdi etiket={etiket} ipucu={ipucu} hata={hata} required={p.zorunlu} inputMode={p.tur === 'sayi' ? 'decimal' : undefined}
      value={typeof deger === 'string' ? deger : ''} onChange={(o) => { yaz(o.target.value); }} />
  );
}
