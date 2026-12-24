import { useState } from 'react';
import type { KapaliSaatIsi, PLAN_ONAY_KOMUTLARI, PlanCevabi, PlanOnayKomutu, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { Dugme, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { gunSaat } from '../motor/atolye/canli-onizleme.ts';
import {
  acmaOzeti, calismayaAc, calismayiGeriAl, canliDegistiMi, canliDegistiOku, gerekceIsterMi, gonderHataIletisi, kapaliSaatIsleri, senaryoHataIletisi, sonradanBaslayanMi,
} from '../motor/atolye/gonder.ts';
import { ekMesaiKontrol, paKontrol, paPlanKontrol, paRedVar, planFarki, sunucuEkMesai, type SunucuSenaryosu } from '../motor/atolye/kurallar.ts';
import { KararGecmisi, Kontrol, PlanAyrintisi } from '../motor/atolye/onay-parcalari.tsx';
import { Degisenler, KAPALI_SAAT_SONUCU, KapaliSaatSayisi, KapaliSaatUyarisi, MetinAlani, NOT_EN_COK } from './YayinParcalari.tsx';
import type { YayinSatiri } from './yayin.ts';

// Şeritte açılan başka plan: onay bekleyen, kayıtlı ya da geçmiş sürüm. Komutlar plan modülünün senaryo uçlarıdır; kim yapabilir sunucunun
// `yapabilir` bayraklarındadır. Sunucunun soruları (canlı değişti, sonradan başlayan iş, 4 saat kuralı) pencereyle değil şeritte sorulur.
// Yollar sözleşmedekiyle tip denetiminde eşlenir (istemci sözleşmeyi yalnız tip olarak ithal eder).
const ONAY_YOLLARI: { readonly [K in PlanOnayKomutu]: (typeof PLAN_ONAY_KOMUTLARI)[K]['yol'] } = {
  'onaya-gonder': '/plan/senaryolar/:id/onaya-gonder',
  'onaydan-cek': '/plan/senaryolar/:id/onaydan-cek',
  'geri-gonder': '/plan/senaryolar/:id/geri-gonder',
  'canliya-al': '/plan/senaryolar/:id/canliya-al',
};

export interface YayinPlaniOzellikleri {
  o: PlanlamaEkranOzellikleri;
  s: SunucuSenaryosu;
  sen: SenaryolarCevabi;
  senYaz: (s: SenaryolarCevabi) => void;
  // undefined: okunuyor; null: okunamadı ya da yok.
  plan: PlanCevabi | null | undefined;
  onceki: PlanCevabi | null | undefined;
  satirlar: readonly YayinSatiri[];
  gosterilen: string | null;
  goster: (x: YayinSatiri) => void;
  // Kişinin gönderilmemiş değişikliği varken plan çalışmaya açılmaz: açılan plan onların altına girerdi.
  degisiklikVar: boolean;
  // Ortak planda canlıya alınmamış iş var (ya da bilinmiyor): çalışmaya açmak onun yerine yazar, önce söylenir.
  calismaFarkli: boolean;
  bitti: (ileti: string) => void;
  kapat: () => void;
}

type Soru = 'geri' | 'ac' | 'vazgec';

export function YayinPlani({ o, s, sen, senYaz, plan, onceki, satirlar, gosterilen, goster, degisiklikVar, calismaFarkli, bitti, kapat }: YayinPlaniOzellikleri) {
  const { bildir } = useBildirim();
  const [gidiyor, setGidiyor] = useState(false);
  const [metin, setMetin] = useState('');
  const [notAcik, setNotAcik] = useState(false);
  const [soru, setSoru] = useState<Soru | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  // Sunucunun soruları; yeni cevap öncekilerin üstüne eklenir (iki soru art arda gelebilir).
  const [canliUyarisi, setCanliUyarisi] = useState<string | null>(null);
  const [baslayan, setBaslayan] = useState<string | null>(null);
  const [gerekce, setGerekce] = useState<string | null>(null);
  const [kapaliSaat, setKapaliSaat] = useState<readonly KapaliSaatIsi[] | null>(null);
  const gecmis = s.durum === 'canliya_alindi';
  const y = s.yapabilir;
  const canliSurum = sen.canliSurum;
  const f = plan ? planFarki(plan, onceki ?? null, gecmis ? 0 : Date.now()) : null;
  const K = gecmis ? [] : [...paKontrol(s, sen.canli, canliSurum, [...paPlanKontrol(f, onceki != null), ...ekMesaiKontrol(sunucuEkMesai(plan ?? null))]),
    ...(baslayan === null ? [] : [['uyari', baslayan] as const]), ...(gerekce === null ? [] : [['uyari', gerekce] as const])].map(([d, t]): ['ok' | 'uyari' | 'red', string] => [d, t]);
  const red = paRedVar(K);
  const eskidi = canliUyarisi ?? (s.canliDegisti && s.durum === 'onayda'
    ? `Bu plan hazırlandıktan sonra canlı plan değişti (sürüm ${String(s.tabanPlanSurumu)} → ${String(canliSurum)}). Canlıya alırsanız aşağıdaki değişiklikler o sürümün üstüne yazılır.` : null);
  const zorunlu = soru === 'geri' || gerekce !== null;
  const eksik = zorunlu && metin.trim() === '';

  const gec = async (k: PlanOnayKomutu | 'vazgec', ek: Record<string, unknown>, tamam: (r: SenaryolarCevabi) => string): Promise<void> => {
    if (gidiyor) return;
    setGidiyor(true); setHata(null);
    const yol = k === 'vazgec' ? `/plan/senaryolar/${String(s.id)}/vazgec` : ONAY_YOLLARI[k].replace(':id', String(s.id));
    const govde = { surum: s.surum, ...ek };
    try {
      const r = k === 'canliya-al' ? await tekrarKorumaliGonder((d) => api.post<SenaryolarCevabi>(yol, govde, d)) : await api.post<SenaryolarCevabi>(yol, govde);
      senYaz(r);
      if (k === 'canliya-al') o.yenile();
      bitti(tamam(r));
    } catch (e) {
      const kapali = k === 'canliya-al' ? kapaliSaatIsleri(e) : null;
      if (kapali !== null) setKapaliSaat(kapali);
      else if (k === 'canliya-al' && canliDegistiMi(e)) setCanliUyarisi(await canliDegistiOku());
      else if (k === 'canliya-al' && sonradanBaslayanMi(e)) setBaslayan(`${e.govde.mesaj} Onaylarsanız çalışan iş şimdiye sabitlenir, makinesinin kalan işleri ardından yeniden dizilir.`);
      else if (k === 'canliya-al' && gerekceIsterMi(e)) setGerekce(e.govde.mesaj);
      else {
        setHata(e instanceof ApiHatasi && e.durum === 409 ? senaryoHataIletisi(e, 'İşlem yapılamadı.') : hataIletisi(e, 'İşlem yapılamadı.'));
        api.get<SenaryolarCevabi>('/plan/senaryolar').then(senYaz, () => undefined);
      }
    } finally { setGidiyor(false); }
  };
  const canliyaAl = (): void => {
    void gec('canliya-al', {
      ...(eskidi === null ? {} : { cakismalariKabul: true }), ...(baslayan === null ? {} : { baslayanlar: 'sabitle' }), ...(gerekce === null ? {} : { dortSaatGerekcesi: metin.trim() }),
      ...(kapaliSaat === null ? {} : { kapaliSaatKabul: kapaliSaat.map((x) => x.isEmriId) }),
    }, (r) => `Sürüm ${String(r.canliSurum)} canlıda. Tezgâh kuyrukları ve operatör ekranı bu planı gösterir.`);
  };
  // Çalışmaya aç (507 3 a): planın yerleşimi ortak çalışmaya yazılır; bildirimden yazmadan önceki sürüme dönülür (508 2 a).
  const ac = async (): Promise<void> => {
    if (!o.komut || gidiyor) return;
    setGidiyor(true); setHata(null);
    try {
      const r = await calismayaAc({ komut: o.komut, taslakId: s.id, taslakSurumu: s.surum });
      const geriAl = (): void => {
        calismayiGeriAl(r.calismaSurumu).then(() => { bildir('tamam', 'Çalışma açmadan önceki haline döndü.'); o.yenile(); }, (e: unknown) => { bildir('hata', gonderHataIletisi(e)); });
      };
      bildir('tamam', `"${s.ad}" çalışmaya yüklendi: ${acmaOzeti(r)}`, { eylem: { etiket: 'Geri al', yap: geriAl } });
      kapat(); o.yenile();
    } catch (e) { setHata(gonderHataIletisi(e)); } finally { setGidiyor(false); }
  };
  const acabilir = o.yetki.planYaz && o.komut !== null && !gecmis;
  const vazgecebilir = s.durum === 'acik' && s.benim && o.yetki.planStudyo;
  const kararVar = !gecmis && (y?.canliyaAl === true || y?.geriGonder === true || y?.onaydanCek === true || y?.onayaGonder === true || acabilir || vazgecebilir);
  const geciken = sen.canli?.geciken ?? null, buGeciken = s.gostergeler?.geciken ?? null;
  const sorular: Record<Soru, { ileti: string; dugme: string; yap: () => void }> = {
    geri: { ileti: '', dugme: 'Geri gönder', yap: () => { void gec('geri-gonder', { neden: metin.trim() }, () => `"${s.ad}" nedeniyle birlikte geri gönderildi.`); } },
    ac: { ileti: `${calismaFarkli ? 'Ortak planda canlıya alınmamış değişiklik var. ' : ''}Ortak planın yerine "${s.ad}" yüklenir; bildirimden geri alınabilir.`, dugme: 'Yükle', yap: () => { void ac(); } },
    vazgec: { ileti: `"${s.ad}" planından vazgeçilir; canlı plan değişmez.`, dugme: 'Vazgeç', yap: () => { void gec('vazgec', {}, () => `"${s.ad}" planından vazgeçildi.`); } },
  };
  return (
    <>
      <div className="ypn-govde">
        {eskidi !== null && <p className="ypn-uyari" role="alert"><Simge ad="alert" boyut="k" /><span>{eskidi}</span></p>}
        {kapaliSaat !== null && <KapaliSaatUyarisi isler={kapaliSaat} odakla>{`${acabilir ? 'Önerilen: Çalışmaya aç ile planı yeniden kurun' : y?.geriGonder === true ? 'Önerilen: planı yeniden kurulması için geri gönderin' : 'Önerilen: planı yeniden kurun'}. ${KAPALI_SAAT_SONUCU}`}</KapaliSaatUyarisi>}
        <section className="ypn-degisen" aria-label={gecmis ? 'Bu sürümde değişenler' : 'Canlıya göre değişenler'}>
          <h3>{gecmis ? 'Bu sürümde değişenler' : 'Canlıya göre değişenler'} {satirlar.length > 0 && <span>{satirlar.length}</span>}</h3>
          {plan === undefined || onceki === undefined ? <p className="ypn-sessiz" role="status">Okunuyor</p>
            : plan === null ? <p className="ypn-sessiz" role="status">Bu planın yerleşimi okunamadı.</p>
              : gecmis && onceki === null ? <p className="ypn-sessiz">Önceki sürüm yok; değişenler yazılamaz.</p>
                : <Degisenler l={satirlar} gosterilen={gosterilen} goster={goster} bos="Yeri değişen iş yok." />}
          {gecmis && onceki != null && <p className="ypn-sessiz">Bir önceki sürüme göredir; o zamandan sonra biten işler listede olmayabilir.</p>}
        </section>
        <section className="ypn-kontrol" aria-label="Sonuç ve kontrol">
          <h3>Sonuç ve kontrol</h3>
          <ul className="ypn-ozet">
            <li><Simge ad="user" boyut="k" /><span>{`${s.acan ?? '—'} · ${gunSaat(s.onay?.gonderme ?? s.acilma)}${s.onay?.not ? ` · ${s.onay.not}` : ''}`}</span></li>
            <li><Simge ad="clock" boyut="k" /><span>{gecmis ? `Geciken sipariş ${buGeciken === null ? '—' : String(buGeciken)}` : `Geciken sipariş ${geciken === null ? '—' : String(geciken)} → ${buGeciken === null ? '—' : String(buGeciken)}`}</span></li>
          </ul>
          {!gecmis && <Kontrol K={K} />}
        </section>
        <div className="ypn-tam"><KararGecmisi s={s} /></div>
        {!gecmis && (
          <details className="ypn-ayrinti">
            <summary>Ayrıntı: canlıyla karşılaştırma, tezgâhlar, motor ayarı, bitişi değişen siparişler</summary>
            <PlanAyrintisi s={s} canli={sen.canli} pa={plan ?? null} pc={onceki ?? null} f={f} o={o} motorDegisti={() => { api.get<SenaryolarCevabi>('/plan/senaryolar').then(senYaz, () => undefined); }} />
          </details>
        )}
      </div>
      {!gecmis && (
        <footer className="ypn-karar">
          {soru !== null && sorular[soru].ileti !== '' && <p role="alert">{sorular[soru].ileti}</p>}
          {(zorunlu || notAcik) && soru !== 'ac' && soru !== 'vazgec' && (
            <MetinAlani etiket={soru === 'geri' ? 'Geri gönderme nedeni (zorunlu)' : gerekce !== null ? 'Gerekçe (zorunlu: 4 saat kuralı; onay kaydına adınızla yazılır)' : 'Not'} deger={metin} yaz={setMetin} zorunlu={zorunlu} odakla={soru === 'geri' || gerekce !== null} />
          )}
          {soru !== null ? (
            <span className="ypn-dugmeler">
              <Dugme disabled={gidiyor} onClick={() => { setSoru(null); setMetin(''); }}>{soru === 'vazgec' ? 'Kalsın' : 'Vazgeç'}</Dugme>
              <Dugme tur="birincil" simge={soru === 'geri' ? 'back' : soru === 'ac' ? 'edit' : 'x'} yukleniyor={gidiyor} disabled={gidiyor || eksik} onClick={sorular[soru].yap}>{sorular[soru].dugme}</Dugme>
            </span>
          ) : (
            <>
              {(s.durum === 'acik' && y?.onayaGonder === true && !notAcik || acabilir || vazgecebilir) && (
                <span className="ypn-baglar">
                  {s.durum === 'acik' && y?.onayaGonder === true && !notAcik && <button type="button" className="ypn-bag" onClick={() => { setNotAcik(true); }}><Simge ad="edit" boyut="k" />Not ekle</button>}
                  {acabilir && <button type="button" className="ypn-bag" disabled={gidiyor || degisiklikVar} title={degisiklikVar ? 'Önce kendi değişikliklerinizi canlıya alın ya da silin' : 'Planın yerleşimini ortak çalışmaya yazar'} onClick={() => { setSoru('ac'); }}><Simge ad="layers" boyut="k" />Çalışmaya aç</button>}
                  {vazgecebilir && <button type="button" className="ypn-bag" disabled={gidiyor} onClick={() => { setSoru('vazgec'); }}><Simge ad="trash" boyut="k" />Plandan vazgeç</button>}
                </span>
              )}
              {kapaliSaat !== null && <KapaliSaatSayisi adet={kapaliSaat.length} />}
              <span className="ypn-dugmeler">
                {s.durum === 'onayda' && y?.geriGonder === true && <Dugme simge="back" disabled={gidiyor} onClick={() => { setMetin(''); setSoru('geri'); }}>Geri gönder</Dugme>}
                {s.durum === 'onayda' && y?.onaydanCek === true && <Dugme simge="back" disabled={gidiyor} onClick={() => { void gec('onaydan-cek', {}, () => `"${s.ad}" onaydan çekildi.`); }}>Onaydan çek</Dugme>}
                {s.durum === 'onayda' && y?.canliyaAl === true && <Dugme tur={kapaliSaat !== null ? 'ikincil' : 'birincil'} simge="check" yukleniyor={gidiyor} disabled={gidiyor || red || eksik} onClick={canliyaAl}>{baslayan !== null ? 'Sabitle ve canlıya al' : eskidi !== null || kapaliSaat !== null ? 'Yine de canlıya al' : 'Onayla ve canlıya al'}</Dugme>}
                {s.durum === 'acik' && y?.onayaGonder === true && <Dugme tur="birincil" simge="upload" yukleniyor={gidiyor} disabled={gidiyor || red} onClick={() => { void gec('onaya-gonder', { not: metin.trim().slice(0, NOT_EN_COK) || null }, () => `"${s.ad}" onaya gönderildi.`); }}>Onaya gönder</Dugme>}
              </span>
            </>
          )}
          {hata !== null && <p role="alert" className="ypn-hata">{hata}</p>}
          {eksik && <p className="ypn-sessiz" role="status">{soru === 'geri' ? 'Neden yazınca açılır.' : 'Gerekçe yazınca açılır.'}</p>}
          {red && soru === null && <p className="ypn-sessiz" role="status">Kontroldeki engel giderilince açılır.</p>}
          {s.durum === 'onayda' && y?.canliyaAl !== true && <p className="ypn-sessiz">Onaylayacak kişi bekleniyor; canlı plan değişmedi.</p>}
          {s.durum === 'onayda' && s.benim && <p className="ypn-sessiz">Değişiklikleriniz ortak planda; onaydan çekerseniz taslağınıza dönmez.</p>}
          {!kararVar && s.durum !== 'onayda' && <p className="ypn-sessiz">Bu rol planı yalnız görür.</p>}
        </footer>
      )}
    </>
  );
}
