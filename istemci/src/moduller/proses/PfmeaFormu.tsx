import { useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { eylemOnceligi } from '#paylasilan/pfmea.ts';
import type {
  PfmeaAksiyonDurumu, PfmeaAksiyonTuru, PfmeaApKurali, PfmeaApGovdesi, PfmeaCevabi, PfmeaKaydetGovdesi, PfmeaOnceligi, PfmeaSatirGirdisi, PfmeaSatiri, ProsesOperasyonu,
} from '#paylasilan/sozlesme/proses.ts';
import { CokSatir, Dugme, FormPenceresi, Girdi, OnayPenceresi, Rozet, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, useHataOdagi } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AKSIYON_DURUMU, AKSIYON_TURU, AP, IS_OGESI_TURU, aksiyonVar, bosKural, listeKur } from './pfmea.ts';

const AKSIYON_TURLERI = (Object.keys(AKSIYON_TURU) as PfmeaAksiyonTuru[]).map((t) => ({ deger: t, baslik: AKSIYON_TURU[t] }));
const AKSIYON_DURUMLARI = (Object.keys(AKSIYON_DURUMU) as PfmeaAksiyonDurumu[]).map((t) => ({ deger: t, baslik: AKSIYON_DURUMU[t].metin }));

// Bütün liste tek istekle yazılır; aynı istek kimliği yeniden denemede çift yazımı önler.
export async function pfmeaYaz(malzemeNo: number, govde: PfmeaKaydetGovdesi, istekKimligi?: string): Promise<{ surum: number }> {
  return tekrarKorumaliGonder((deneme) => api.post<{ surum: number }>(`/proses/pfmea/${String(malzemeNo)}/kaydet`, govde, {
    istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
  }), istekKimligi === undefined ? undefined : { istekKimligi });
}

const PUANLAR = Array.from({ length: 10 }, (_, i) => ({ deger: String(i + 1), baslik: String(i + 1) }));
const PUAN_DEGERLERI = PUANLAR.map((p) => p.deger);

// S/O/D puanı 1-10 düğmeleriyle (3966 a): tek dokunuşla seçilir, seçili puana yeniden basmak puanı boşaltır.
function PuanSecici({ etiket, deger, hata, degistir }: { etiket: string; deger: string; hata: string | undefined; degistir: (x: string) => void }) {
  return (
    <fieldset className="tc-proses-pf-puan" aria-invalid={hata === undefined ? undefined : true}>
      <legend className="tc-proses-form-etiket">{etiket}</legend>
      <div className="tc-proses-pf-puan-dugmeler">
        {PUAN_DEGERLERI.map((p) => (
          <button key={p} type="button" aria-pressed={deger === p} aria-label={`${etiket}: ${p}`} onClick={() => { degistir(deger === p ? '' : p); }}>{p}</button>
        ))}
      </div>
      {hata !== undefined && <small className="tc-proses-form-hata" role="alert">{hata}</small>}
    </fieldset>
  );
}

interface Degerler {
  opNo: string; balonNo: string; nedenIsOgesiSira: string; islev: string; hataTuru: string; etki: string; siddet: string; neden: string; olasilik: string;
  onleme: string; tespit: string; tespitPuani: string; aksiyonlar: AksiyonDegeri[]; sonraSiddet: string; sonraOlasilik: string; sonraTespit: string; gerekce: string;
}
interface AksiyonDegeri { tur: PfmeaAksiyonTuru; metin: string; sorumlu: string; sonGun: string; durum: PfmeaAksiyonDurumu; tamamlanma: string; kanit: string }
const bosAksiyon = (): AksiyonDegeri => ({ tur: 'onleme', metin: '', sorumlu: '', sonGun: '', durum: 'acik', tamamlanma: '', kanit: '' });

const m = (x: string | null): string => x ?? '';
const n = (x: number | null): string => (x === null ? '' : String(x));
const bosMu = (x: string): string | null => (x.trim() === '' ? null : x.trim());
const sayi = (x: string): number | null => (x === '' ? null : Number(x));

function ilkDegerler(s: PfmeaSatiri | null): Degerler {
  return {
    opNo: n(s?.opNo ?? null), balonNo: n(s?.balonNo ?? null), nedenIsOgesiSira: n(s?.nedenIsOgesiSira ?? null), islev: m(s?.islev ?? null), hataTuru: s?.hataTuru ?? '', etki: m(s?.etki ?? null),
    siddet: n(s?.siddet ?? null), neden: m(s?.neden ?? null), olasilik: n(s?.olasilik ?? null), onleme: m(s?.onleme ?? null), tespit: m(s?.tespit ?? null),
    tespitPuani: n(s?.tespitPuani ?? null),
    aksiyonlar: (s?.aksiyonlar ?? []).map((a) => ({
      tur: a.tur, metin: a.metin, sorumlu: m(a.sorumlu), sonGun: m(a.sonGun), durum: a.durum, tamamlanma: m(a.tamamlanma), kanit: m(a.kanit),
    })),
    sonraSiddet: n(s?.sonraSiddet ?? null), sonraOlasilik: n(s?.sonraOlasilik ?? null), sonraTespit: n(s?.sonraTespit ?? null), gerekce: m(s?.gerekce ?? null),
  };
}

// Aksiyon sonrası puan yalnız tamamlanmış aksiyonu olan zincirde gider (sunucu kuralı); tamamlanma tarihi yalnız tamamlanmış aksiyonda.
const tamamVar = (d: Degerler): boolean => d.aksiyonlar.some((a) => a.durum === 'tamam');

// Gerekçe yalnız alan görünürken gider: aksiyon yazılınca ya da öncelik düşünce eski gerekçe kendiliğinden kalkar.
function girdiKur(d: Degerler, gerekceAcik: boolean, zincirNo: number | null): PfmeaSatirGirdisi {
  const sonra = tamamVar(d);
  return {
    zincirNo,
    opNo: sayi(d.opNo), balonNo: sayi(d.balonNo), nedenIsOgesiSira: sayi(d.nedenIsOgesiSira), islev: bosMu(d.islev), hataTuru: d.hataTuru.trim(), etki: bosMu(d.etki), siddet: sayi(d.siddet),
    neden: bosMu(d.neden), olasilik: sayi(d.olasilik), onleme: bosMu(d.onleme), tespit: bosMu(d.tespit), tespitPuani: sayi(d.tespitPuani),
    aksiyonlar: d.aksiyonlar.map((a) => ({
      tur: a.tur, metin: a.metin.trim(), sorumlu: bosMu(a.sorumlu), sonGun: a.sonGun === '' ? null : a.sonGun, durum: a.durum,
      tamamlanma: a.durum === 'tamam' && a.tamamlanma !== '' ? a.tamamlanma : null, kanit: bosMu(a.kanit),
    })),
    sonraSiddet: sonra ? sayi(d.sonraSiddet) : null, sonraOlasilik: sonra ? sayi(d.sonraOlasilik) : null, sonraTespit: sonra ? sayi(d.sonraTespit) : null,
    gerekce: gerekceAcik ? bosMu(d.gerekce) : null,
  };
}

function dogrula(d: Degerler): Record<string, string> {
  const h: Record<string, string> = {};
  if (d.hataTuru.trim() === '') h['hataTuru'] = 'Hata türü yazılmalı.';
  d.aksiyonlar.forEach((a, i) => { if (a.metin.trim() === '') h[`aksiyonlar.${String(i)}.metin`] = 'Aksiyon yazılmalı.'; });
  const sonra = [d.sonraSiddet, d.sonraOlasilik, d.sonraTespit];
  if (tamamVar(d) && sonra.some((x) => x !== '') && sonra.some((x) => x === '')) h['sonraSiddet'] = 'Aksiyon sonrası şiddet, olasılık ve tespit birlikte verilir.';
  return h;
}

function OncelikOnizleme({ oncelik, kuralVar, etiket = 'Öncelik' }: { oncelik: PfmeaOnceligi | null; kuralVar: boolean; etiket?: string }) {
  return (
    <div className="tc-proses-pf-onizleme" aria-live="polite">
      <span className="tc-proses-form-etiket">{etiket}</span>
      {oncelik !== null ? <Rozet ton={AP[oncelik].ton}>{AP[oncelik].metin}</Rozet>
        : <small>{kuralVar ? 'Şiddet, olasılık ve tespit puanı girilince hesaplanır.' : 'Öncelik tablosu boş; hesaplanmaz.'}</small>}
    </div>
  );
}

interface Ozellikler {
  malzemeNo: number;
  veri: PfmeaCevabi;
  operasyonlar: readonly ProsesOperasyonu[];
  // Düzenlenen satır; null yeni zincir.
  satir: PfmeaSatiri | null;
  kapat: () => void;
}

// Hata zinciri formu (3848-2, önizleme #a-satir): operasyon -> işlev -> hata türü -> etki (S) -> neden (O) -> önleme ve tespit (D)
// -> aksiyon. Kayıt bütün listeyi yazar ve PFMEA sürümünü artırır. Durum ve alanlar ortaktır: telefonda ve yeni zincirde yan
// pencerede, geniş ekranda matrisin yanındaki panelde (3966 a) çizilir.
function usePfmeaFormu({ malzemeNo, veri, operasyonlar, satir, kapat }: Ozellikler, kayittaKapat = true) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const pfmea = veri.pfmea;
  // Gerekçe alanı Yüksek öncelikli aksiyonsuz zincirde açılır; kayıtlı gerekçesi olan zincirde de görünür kalır (silinebilsin).
  const gerekceGorunur = (x: Degerler): boolean => satir?.gerekce != null
    || (eylemOnceligi(veri.apKurallari, sayi(x.siddet), sayi(x.olasilik), sayi(x.tespitPuani)) === 'yuksek' && !aksiyonVar(x));
  const form = useForm<Degerler, { surum: number }>({
    ilk: ilkDegerler(satir),
    hataIletisi: 'Hata zinciri kaydedilemedi.',
    dogrula,
    // Sunucu yolu bütün listedeki sırayla gelir (satirlar.<n>.alan): bu zincirin sırasıysa forma düşer.
    alanEsle: (alan) => {
      const n = satir === null ? (pfmea?.satirlar.length ?? 0) : (pfmea?.satirlar.findIndex((x) => x.sira === satir.sira) ?? -1);
      const onek = `satirlar.${String(n)}.`;
      return alan.startsWith(onek) ? alan.slice(onek.length) : null;
    },
    kaydet: async (d) => {
      const satirlar = listeKur(pfmea?.satirlar ?? [], satir?.sira ?? null, girdiKur(d, gerekceGorunur(d), satir?.zincirNo ?? null));
      const c = await pfmeaYaz(malzemeNo, { surum: pfmea?.surum ?? null, satirlar }, istekKimligi);
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(malzemeNo) });
      return c;
    },
    basarili: () => { bildirim.bildir('tamam', 'Hata zinciri kaydedildi.'); if (kayittaKapat) kapat(); },
  });
  const d = form.degerler;
  const oncelik = eylemOnceligi(veri.apKurallari, sayi(d.siddet), sayi(d.olasilik), sayi(d.tespitPuani));
  const opSecenekleri = operasyonlar.filter((o) => !o.fason).map((o) => ({ deger: String(o.opNo), baslik: `OP ${String(o.opNo)} · ${o.ad}` }));
  // Rotadan kalkmış operasyonun satırı açılınca değeri seçenekte kalsın.
  if (d.opNo !== '' && !opSecenekleri.some((o) => o.deger === d.opNo)) opSecenekleri.push({ deger: d.opNo, baslik: `OP ${d.opNo} · rotada yok` });
  const balonSecenekleri = veri.balonlar.map((b) => ({ deger: String(b.no), baslik: `${String(b.no)} · ${b.nominal}${b.sinif === null ? '' : ` · ${b.sinif}`}` }));
  if (d.balonNo !== '' && !balonSecenekleri.some((b) => b.deger === d.balonNo)) balonSecenekleri.push({ deger: d.balonNo, baslik: `${d.balonNo} · resimde yok` });
  // Nedenin iş öğesi (adım 2 yapısı) zincirle aynı operasyondadır; operasyon değişince seçim düşer.
  const ogeSecenekleri = (pfmea?.isOgeleri ?? []).filter((o) => String(o.opNo) === d.opNo)
    .map((o) => ({ deger: String(o.sira), baslik: `${IS_OGESI_TURU[o.tur]} · ${o.ad}` }));
  const puan = (ad: 'siddet' | 'olasilik' | 'tespitPuani' | 'sonraSiddet' | 'sonraOlasilik' | 'sonraTespit', etiket: string) => (
    <PuanSecici etiket={etiket} deger={d[ad]} hata={form.hata(ad)} degistir={(x) => { form.degistir({ [ad]: x }); }} />
  );
  const sonraAcik = tamamVar(d);
  const sonraOncelik = sonraAcik ? eylemOnceligi(veri.apKurallari, sayi(d.sonraSiddet), sayi(d.sonraOlasilik), sayi(d.sonraTespit)) : null;
  const aksiyonYaz = (i: number, yama: Partial<AksiyonDegeri>) => { form.degistir({ aksiyonlar: d.aksiyonlar.map((a, j) => (j === i ? { ...a, ...yama } : a)) }); };

  const alanlar = (
    <>
      <p className="tc-proses-not">Kayıt yeni PFMEA sürümü açar.</p>
      <div className="tc-proses-form-iki">
        <Secim etiket="Operasyon" value={d.opNo} bosSecenek="Seçilmedi" secenekler={opSecenekleri} hata={form.hata('opNo')}
          onChange={(o) => { form.degistir({ opNo: o.target.value, nedenIsOgesiSira: '' }); }} />
        <Secim etiket="Karakteristik (balon)" {...form.alan('balonNo')} bosSecenek="Seçilmedi" secenekler={balonSecenekleri}
          ipucu={veri.balonlar.length === 0 ? 'Parçanın Kalite Merkezi resminde balon yok.' : undefined} />
      </div>
      <Girdi etiket="İşlev" ipucu="Operasyonun ya da adımın yapması gereken" maxLength={200} {...form.alan('islev')} />
      <Girdi etiket="Hata türü" required maxLength={200} {...form.alan('hataTuru')} />
      <div className="tc-proses-pf-puanli">
        <Girdi etiket="Etki" maxLength={200} {...form.alan('etki')} />
        {puan('siddet', 'Şiddet (1-10)')}
        <Girdi etiket="Neden" maxLength={200} {...form.alan('neden')} />
        {puan('olasilik', 'Olasılık (1-10)')}
        <Girdi etiket="Tespit kontrolü" maxLength={200} {...form.alan('tespit')} />
        {puan('tespitPuani', 'Tespit puanı (1-10)')}
      </div>
      <div className="tc-proses-form-iki">
        <Secim etiket="Nedenin iş öğesi (4M)" {...form.alan('nedenIsOgesiSira')} bosSecenek="Seçilmedi" secenekler={ogeSecenekleri}
          ipucu={ogeSecenekleri.length === 0 ? 'Bu operasyonda yapı öğesi yok (adım 2).' : undefined} />
        <Girdi etiket="Önleme kontrolü" maxLength={200} {...form.alan('onleme')} />
      </div>
      <OncelikOnizleme oncelik={oncelik} kuralVar={veri.apKurallari.length > 0} />
      <fieldset className="tc-proses-form-liste">
        <legend>Aksiyonlar (adım 6)</legend>
        {d.aksiyonlar.map((a, i) => (
          <div key={i} className="tc-proses-pf-aksiyon-satir" role="group" aria-label={`Aksiyon ${String(i + 1)}`}>
            <div className="tc-proses-pf-aksiyon-bas">
              <b>Aksiyon {i + 1}</b>
              <Dugme simge="trash" aria-label={`Aksiyon ${String(i + 1)} sil`} onClick={() => { form.degistir({ aksiyonlar: d.aksiyonlar.filter((_, j) => j !== i) }); }} />
            </div>
            <Girdi etiket="Aksiyon" maxLength={300} value={a.metin} hata={form.hata(`aksiyonlar.${String(i)}.metin`)} onChange={(o) => { aksiyonYaz(i, { metin: o.target.value }); }} />
            <div className="tc-proses-pf-aksiyon-cift">
              <Secim etiket="Tür" value={a.tur} secenekler={AKSIYON_TURLERI} onChange={(o) => { aksiyonYaz(i, { tur: o.target.value as PfmeaAksiyonTuru }); }} />
              <Secim etiket="Durum" value={a.durum} secenekler={AKSIYON_DURUMLARI}
                onChange={(o) => { aksiyonYaz(i, { durum: o.target.value as PfmeaAksiyonDurumu }); }} />
            </div>
            <Girdi etiket="Sorumlu" maxLength={80} value={a.sorumlu} onChange={(o) => { aksiyonYaz(i, { sorumlu: o.target.value }); }} />
            <div className="tc-proses-pf-aksiyon-tarih">
              <Girdi etiket="Son gün" type="date" value={a.sonGun} onChange={(o) => { aksiyonYaz(i, { sonGun: o.target.value }); }} />
              <Girdi etiket="Tamamlanma" type="date" value={a.durum === 'tamam' ? a.tamamlanma : ''} disabled={a.durum !== 'tamam'}
                hata={form.hata(`aksiyonlar.${String(i)}.tamamlanma`)} onChange={(o) => { aksiyonYaz(i, { tamamlanma: o.target.value }); }} />
            </div>
            <Girdi etiket="Kanıt" ipucu="Belge no, ölçüm, talimat revizyonu" maxLength={300} value={a.kanit} onChange={(o) => { aksiyonYaz(i, { kanit: o.target.value }); }} />
          </div>
        ))}
        <Dugme simge="plus" disabled={d.aksiyonlar.length >= 20} onClick={() => { form.degistir({ aksiyonlar: [...d.aksiyonlar, bosAksiyon()] }); }}>Aksiyon ekle</Dugme>
      </fieldset>
      <fieldset className="tc-proses-form-liste" disabled={!sonraAcik}>
        <legend>Aksiyon sonrası değerlendirme</legend>
        {!sonraAcik && <p className="tc-proses-not">En az bir aksiyon tamamlanınca yeniden puanlanır.</p>}
        <div className="tc-proses-pf-puanli">
          {puan('sonraSiddet', 'Sonra şiddet')}
          {puan('sonraOlasilik', 'Sonra olasılık')}
          {puan('sonraTespit', 'Sonra tespit')}
        </div>
        {sonraAcik && <OncelikOnizleme etiket="Sonraki öncelik" oncelik={sonraOncelik} kuralVar={veri.apKurallari.length > 0} />}
      </fieldset>
      {gerekceGorunur(d) && (
        <CokSatir etiket="Aksiyonsuz bırakma gerekçesi" rows={2} maxLength={300} {...form.alan('gerekce')}
          ipucu="Yüksek öncelikli zincir aksiyonsuz kalacaksa yayın için gerekçe yazılır (adım 7)." />
      )}
    </>
  );
  return { form, alanlar };
}

export function PfmeaFormu(o: Ozellikler) {
  const { form, alanlar } = usePfmeaFormu(o);
  return (
    <FormPenceresi acik kapat={o.kapat} baslik={o.satir === null ? 'Hata zinciri ekle' : `Hata zinciri · ${o.satir.hataTuru}`} form={form}>
      {alanlar}
    </FormPenceresi>
  );
}

// Matrisin yanındaki form paneli (3966 a): seçili zincir yerinde düzenlenir, matris görünür kalır. Kaydedilmemiş değişiklik varken
// başka satıra geçmek ya da kapatmak önce sorar.
export function PfmeaPaneli({ baslik, onceki, sonraki, uyarilar, ...o }: Ozellikler & {
  satir: PfmeaSatiri; baslik: string; onceki: (() => void) | null; sonraki: (() => void) | null; uyarilar: readonly { metin: string; yol: string | null }[];
}) {
  // Panel kayıttan sonra açık kalır: kullanıcı matristeki yerini kaybetmez; yeni sürüm gelince panel yeniden kurulur (anahtar).
  const { form, alanlar } = usePfmeaFormu(o, false);
  const kimlik = useId();
  const [ilk] = useState(() => JSON.stringify(form.degerler));
  const [soru, soruYaz] = useState<(() => void) | null>(null);
  const formKok = useRef<HTMLFormElement>(null);
  useHataOdagi(form.hataNo, formKok);
  const sor = (is: () => void) => { if (form.gonderiliyor) return; if (JSON.stringify(form.degerler) !== ilk) soruYaz(() => is); else is(); };
  return (
    <section className="tc-proses-pf-panel" aria-label={`${o.satir.hataTuru} formu`}>
      <header className="tc-proses-pf-panel-bas">
        <span className="tc-proses-pf-op">{baslik}</span>
        <span className="tc-proses-nc-eylem">
          <Dugme simge="chev-left" aria-label="Önceki zincir" disabled={onceki === null} onClick={() => { if (onceki) sor(onceki); }} />
          <Dugme simge="chev-right" aria-label="Sonraki zincir" disabled={sonraki === null} onClick={() => { if (sonraki) sor(sonraki); }} />
          <Dugme simge="x" aria-label="Paneli kapat" onClick={() => { sor(o.kapat); }} />
        </span>
      </header>
      <h4 className="tc-proses-pf-hata">{o.satir.hataTuru}</h4>
      {uyarilar.map((u) => (
        <div key={u.metin} className="tc-proses-uyari tc-proses-pf-uyari" data-ton="uyari">
          <p><Simge ad="alert" />{u.metin}</p>
          {u.yol !== null && <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={u.yol}><Simge ad="chev-right" />Kalite Merkezi'nde aç</Link>}
        </div>
      ))}
      {form.genelHata !== null && <p className="tc-proses-uyari" role="alert"><Simge ad="alert" />{form.genelHata}</p>}
      <form ref={formKok} id={kimlik} className="tc-proses-pf-panel-form" aria-label={`Hata zinciri · ${o.satir.hataTuru}`} noValidate onSubmit={form.gonder}>
        {alanlar}
      </form>
      <footer className="tc-proses-pf-panel-alt">
        <Dugme onClick={() => { sor(o.kapat); }} disabled={form.gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={form.gonderiliyor} tamam={form.kaydedildi}>Kaydet</Dugme>
      </footer>
      <OnayPenceresi acik={soru !== null} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden geç" tehlikeli
        onayla={() => { const is = soru; soruYaz(null); is?.(); }} vazgec={() => { soruYaz(null); }}>
        <p>Bu zincirde kaydedilmemiş değişiklik var. Geçerseniz silinir.</p>
      </OnayPenceresi>
    </section>
  );
}

/* ---------------- AP ayar tablosu (yalnız yönetici) ---------------- */

interface KuralDegerleri { kurallar: PfmeaApKurali[] }
const ARALIKLAR = [['siddet', 'Şiddet'], ['olasilik', 'Olasılık'], ['tespit', 'Tespit']] as const;

function kuralDogrula(d: KuralDegerleri): Record<string, string> {
  const h: Record<string, string> = {};
  d.kurallar.forEach((k, i) => {
    for (const [a, ad] of ARALIKLAR) if (k[a][0] > k[a][1]) h[`kurallar.${String(i)}.${a}`] = `${ad}: alt sınır üstten büyük.`;
  });
  return h;
}

// Kurallar sırayla denenir; aralıklara uyan ilk kural önceliği verir. Tablo boşsa öncelik hesaplanmaz (kaynak tablosu sistemde yok).
export function ApTablosuFormu({ kurallar, kapat }: { kurallar: readonly PfmeaApKurali[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const form = useForm<KuralDegerleri, unknown>({
    ilk: { kurallar: [...kurallar] },
    hataIletisi: 'Öncelik tablosu kaydedilemedi.',
    dogrula: kuralDogrula,
    kaydet: async (d) => {
      const c = await tekrarKorumaliGonder((deneme) => api.post('/proses/pfmea-ap/kaydet', { kurallar: d.kurallar } satisfies PfmeaApGovdesi, {
        istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
      }), { istekKimligi });
      await istemci.invalidateQueries({ queryKey: ['proses', 'pfmea'] });
      return c;
    },
    basarili: () => { bildirim.bildir('tamam', 'Öncelik tablosu kaydedildi.'); kapat(); },
  });
  const k = form.degerler.kurallar;
  const yaz = (i: number, yama: Partial<PfmeaApKurali>) => { form.degistir({ kurallar: k.map((x, j) => (j === i ? { ...x, ...yama } : x)) }); };
  const tasi = (i: number, y: -1 | 1) => {
    const yeni = [...k];
    const [x] = yeni.splice(i, 1);
    if (x !== undefined) yeni.splice(i + y, 0, x);
    form.degistir({ kurallar: yeni });
  };

  return (
    <FormPenceresi acik kapat={kapat} baslik="Eylem önceliği tablosu" form={form}>
      <p className="tc-proses-not">
        Kurallar yukarıdan aşağı denenir; şiddet, olasılık ve tespit puanı aralıklara uyan ilk kural önceliği verir. Hiçbiri uymazsa öncelik boş kalır.
        Tabloyu müşterinin ya da kurumun kullandığı FMEA el kitabından girin.
      </p>
      {k.map((x, i) => (
        <fieldset key={i} className="tc-proses-form-liste" aria-label={`Kural ${String(i + 1)}`}>
          <legend>Kural {i + 1}</legend>
          <div className="tc-proses-pf-kural">
            {ARALIKLAR.map(([a, ad]) => (
              <div key={a} className="tc-proses-pf-aralik" role="group" aria-label={ad}>
                <Secim etiket={`${ad} en az`} value={String(x[a][0])} secenekler={PUANLAR} hata={form.hata(`kurallar.${String(i)}.${a}`)}
                  onChange={(o) => { yaz(i, { [a]: [Number(o.target.value), x[a][1]] }); }} />
                <Secim etiket={`${ad} en çok`} value={String(x[a][1])} secenekler={PUANLAR}
                  onChange={(o) => { yaz(i, { [a]: [x[a][0], Number(o.target.value)] }); }} />
              </div>
            ))}
            <Secim etiket="Öncelik" value={x.oncelik} onChange={(o) => { yaz(i, { oncelik: o.target.value as PfmeaOnceligi }); }}
              secenekler={(Object.keys(AP) as PfmeaOnceligi[]).map((p) => ({ deger: p, baslik: AP[p].metin }))} />
          </div>
          <div className="tc-proses-pf-kural-eylem">
            <Dugme simge="up" aria-label={`Kural ${String(i + 1)} yukarı`} disabled={i === 0} onClick={() => { tasi(i, -1); }} />
            <Dugme simge="down" aria-label={`Kural ${String(i + 1)} aşağı`} disabled={i === k.length - 1} onClick={() => { tasi(i, 1); }} />
            <Dugme simge="trash" aria-label={`Kural ${String(i + 1)} sil`} onClick={() => { form.degistir({ kurallar: k.filter((_, j) => j !== i) }); }} />
          </div>
        </fieldset>
      ))}
      {form.hata('kurallar') !== undefined && <p className="tc-proses-form-hata" role="alert">{form.hata('kurallar')}</p>}
      <Dugme simge="plus" disabled={k.length >= 200} onClick={() => { form.degistir({ kurallar: [...k, bosKural()] }); }}>Kural ekle</Dugme>
    </FormPenceresi>
  );
}
