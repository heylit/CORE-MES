import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { TALEP_STATU_ADLARI } from '#paylasilan/sozlesme/talep-statu-sabitleri.ts';
import { Bant, Dugme, Girdi, OnayPenceresi, useBildirim } from '../../../ortak/arayuz/index.ts';
import { Link } from 'react-router-dom';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../ortak/veri/zaman-metni.ts';
import { eylemAdresi } from './eylem-adresi.ts';
import { onayAyrintisi, type VerilecekOnay } from './onay-adimlari.ts';
import { kendiTalebiMetni } from '../merkez/karar-onayi.ts';
import { asiyorMu, ASIM_METNI, butceSatirlari, type ButceSatiri } from '../merkez/onay-butcesi.ts';
import { butceOzeti, KararPenceresi, OnayOzeti } from '../onay/KararPenceresi.tsx';
import { DURUM, SURE, anahtarlar, cagri } from './ortak.ts';

// 4416 a: rozet sunucunun hesapladığı statüdür; reddedilen talep sahibindedir (ret notu yalnız sahibine gelir). Statü gelmezse saklanan durumun adı.
export const statuMetni = (t: Pick<Talebim, 'durum' | 'statu' | 'talepOnayiReddi' | 'onayiKaldirildi'>): string =>
  (t.onayiKaldirildi ? 'Onayı kaldırıldı' : t.durum === 'talep_onayda' && t.talepOnayiReddi ? 'Reddedildi, sahibinde' : t.statu ? TALEP_STATU_ADLARI[t.statu] : DURUM[t.durum].metin);

// 4918: sürümsüz karar gönderilmez (sunucu yalnız kararını bekleyen talebin sürümünü verir).
const SURUMSUZ = 'Bu talep için şu an karar verilemez: reddedilip sahibine dönmüş ya da değişmiş olabilir. Sayfayı yenileyin.';

// 5124: yeniden onayda talep satın almaya yeni düşmez, kaldığı yere döner.
type Kaldirma = NonNullable<Talebim['yenidenOnay']>;
const kaldirmaMetni = (k: Kaldirma): string => `${k.kisiAdi === null ? 'Onay' : `Onayı ${k.kisiAdi}`} ${tarihSaatMetni(k.zaman)} ${k.kisiAdi === null ? 'kaldırıldı' : 'kaldırdı'}.${k.gerekce === null ? '' : ` Gerekçe: ${k.gerekce}`}`;
const surerMetni = (t: Talebim): string => `Onaylanınca talep kaldığı yerden sürer.${(t.teklifOzeti?.soruldu ?? 0) > 0 ? ' Teklifler duruyor.' : ''}`;

// 4416 a: onay bekleyen talep salt okunur; reddedilen talebi sahibi düzeltir (Düzenle) ve yeniden onaya gönderir.
export function TalepOnayiBandi({ t }: { t: Talebim }) {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const { surum } = t;
  const gonder = useMutation({
    mutationFn: (gorulen: number) => cagri.post('/satin-alma-talepleri/:id/onaya-gonder', { parametre: { id: t.id }, govde: { surum: gorulen }, ...SURE }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }); bildir('tamam', t.onayiKaldirildi?.surdur === true ? `${t.no} kaldığı yerden sürüyor.` : `${t.no} yeniden onaya gönderildi.`); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Talep onaya gönderilemedi.')); },
  });
  const k = t.onayiKaldirildi;
  if (k) {
    const gonderMetni = k.surdur ? 'Talebi sürdür' : 'Yeniden onaya gönder';
    return (
      <Bant ton="uyari" baslik={k.kaydedildi ? `Kaydedildi, ${k.surdur ? 'sürdürülmedi' : 'onaya gönderilmedi'}` : 'Talebin onayı kaldırıldı'}
        eylem={surum === undefined || t.duzenlenebilir !== true ? undefined
          : <Dugme {...(k.kaydedildi ? { tur: 'birincil' as const } : {})} simge="next" yukleniyor={gonder.isPending} onClick={() => gonder.mutate(surum)}>{gonderMetni}</Dugme>}>
        <p>{kaldirmaMetni(k)}</p>
        <p>{k.surdur ? 'Talep sürdürülene kadar teklif ve sipariş adımları durur.' : 'Talep yeniden onaylanana kadar teklif ve sipariş adımları durur.'} Teklifler silinmedi.</p>
      </Bant>
    );
  }
  const planlamada = t.onayAdimlari?.planlama.hal === 'bekliyor';
  if (t.yenidenOnay && (t.talepOnayiReddi === null || t.talepOnayiReddi === undefined)) {
    return (
      <Bant ton="bilgi" baslik={planlamada ? 'Yeniden 1. onay bekliyor (Planlama Müdürü)' : 'Yeniden 2. onay bekliyor'}>
        <p>{kaldirmaMetni(t.yenidenOnay)}</p>
        <p>{surerMetni(t)} O zamana kadar talep değişmez, teklif ve sipariş adımları durur.</p>
      </Bant>
    );
  }
  if (t.talepOnayiReddi === null || t.talepOnayiReddi === undefined) {
    return (
      <Bant ton="bilgi" baslik={planlamada ? '1. onay bekliyor (Planlama Müdürü)' : '2. onay bekliyor'}>
        {planlamada ? 'Planlama onaylayınca 2. onaya gider.' : 'Onaylanınca satın almaya düşer.'} O zamana kadar teklif istenmez ve talep değişmez.
      </Bant>
    );
  }
  return (
    <Bant ton="uyari" baslik={t.onayAdimlari?.planlama.hal === 'ret' ? '1. onayda reddedildi (Planlama)' : 'Talep onayında reddedildi'}
      eylem={surum === undefined ? undefined : <Dugme tur="birincil" simge="next" yukleniyor={gonder.isPending} onClick={() => gonder.mutate(surum)}>Yeniden gönder</Dugme>}>
      Ret notu: {t.talepOnayiReddi}. Düzenleyip yeniden onaya gönderin.
    </Bant>
  );
}

// 4665: talep onayı talebin sayfasında verilir; liste düğmesi, bildirim ve e-posta yalnız bu sayfayı açar, kendiliğinden karar yazmaz (Risk 1).
// Onayla ve Reddet talep ve süreci yüklenmeden etkin değildir. Dört göz açıkken açan ya da adına açılan karar veremez (sunucu da reddeder);
// kapalıyken kendi talebini onaylayan ayrıca sorulur (4661 D2). `yer`: üst bant ya da alt yapışkan çubuk (ön izlemede ikisi).
export type OnayKarariYeri = 'ust' | 'alt';
export const ONAY_KARARI_YERI: OnayKarariYeri = 'ust';
export function TalepOnayKarari({ t, sira, hazir, yer = ONAY_KARARI_YERI, bitti }: { t: Talebim; sira: VerilecekOnay; hazir: boolean; yer?: OnayKarariYeri; bitti: () => void }) {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const beklemeden = sira === 'beklemeden';
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [kendiSor, kendiSorYaz] = useState(false);
  const karar = useMutation({
    mutationFn: ({ sonuc, surum }: { sonuc: 'onay' | 'ret'; surum: number }) => cagri.post('/satin-alma-talepleri/:id/talep-onayi', {
      parametre: { id: t.id }, govde: { sonuc, notlar: not.trim(), surum, asama: sira === 'planlama' ? 'planlama' : 'onay' }, ...SURE,
    }),
    onSuccess: (_c, { sonuc }) => {
      void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      bildir('tamam', sonuc === 'onay' ? `${t.no} onaylandı; ${sira === 'planlama' ? '2. onaya gitti' : t.yenidenOnay ? 'kaldığı yerden sürüyor' : 'satın almaya düştü'}.` : `${t.no} reddedildi; talep sahibine döndü.`);
      bitti();
    },
    onError: (h) => { hataYaz(hataIletisi(h, 'Karar kaydedilemedi.')); },
  });
  // İçeriği değiştiren onaylayamaz ama reddedebilir; sunucuda da öyledir.
  const yalnizRet = t.degistirenOnaylayamaz === true;
  const onayEngeli = yalnizRet ? 'Bu talebi siz değiştirdiniz; başka bir yetkili onaylar.' : null;
  const kendiEngeli = t.planlayanOnaylayamaz === true ? 'Dört göz açık: 1. onayı siz verdiniz; 2. onayı başka bir yetkili verir.' : 'Dört göz açık: kendi talebinizi başka bir yetkili onaylar.';
  const engel = yalnizRet ? (!hazir ? 'Talep yükleniyor; yüklenince karar verilir.' : t.surum === undefined ? SURUMSUZ : null) : t.kendiOnaylayamaz === true ? kendiEngeli : !hazir ? 'Talep yükleniyor; yüklenince karar verilir.' : t.surum === undefined ? SURUMSUZ : null;
  const yaz = (sonuc: 'onay' | 'ret') => { if (t.surum !== undefined) karar.mutate({ sonuc, surum: t.surum }); };
  const ver = (sonuc: 'onay' | 'ret') => {
    if (engel !== null || karar.isPending || (sonuc === 'onay' && onayEngeli !== null)) return;
    if (sonuc === 'ret' && !not.trim()) { hataYaz('Ret nedenini Not alanına yazın; talep sahibi görür.'); return; }
    if (sonuc === 'onay' && beklemeden && !not.trim()) { hataYaz('1. onay verilmedi. Beklemeden onaylama nedenini Not alanına yazın; kayıtta görünür.'); return; }
    hataYaz(null);
    if (sonuc === 'onay' && t.benim === true) { kendiSorYaz(true); return; }
    yaz(sonuc);
  };
  const ilk = t.onayAdimlari?.planlama;
  const sonrasi = sira === 'planlama' ? 'Onaylanınca 2. onaya gider.' : beklemeden ? 'Planlama Müdürü henüz onaylamadı. Nedenini yazarak beklemeden onaylayabilirsiniz.'
    : t.yenidenOnay ? surerMetni(t) : 'Onaylanınca satın almaya düşer ve teklif istenir.';
  return (
    <section className={`sa-onay-karari sa-onay-karari-${yer}`} aria-label="Talep onayı" aria-busy={!hazir}>
      <div className="sa-onay-karari-metin">
        <b>{t.yenidenOnay ? 'Yeniden ' : ''}{sira === 'onay' ? '2. onay bekliyor' : '1. onay (Planlama) bekliyor'}</b>
        {t.yenidenOnay && <span>{kaldirmaMetni(t.yenidenOnay)}</span>}
        <span className="sa-talep-not">{ilk?.hal === 'verildi' && `1. onay: ${onayAyrintisi(ilk)}. `}{sonrasi} Reddedilirse not talep sahibine gider.</span>
      </div>
      <div className="sa-onay-karari-giris">
        <Girdi etiket={beklemeden ? 'Not (zorunlu)' : 'Not (ret için zorunlu)'} value={not} maxLength={1000} disabled={engel !== null} data-onay-notu=""
          onChange={(e) => { notYaz(e.target.value); }} />
        <div className="sa-onay-karari-dugmeler">
          <Dugme simge="x" disabled={engel !== null || karar.isPending} yukleniyor={karar.isPending && karar.variables.sonuc === 'ret'} onClick={() => { ver('ret'); }}>Reddet</Dugme>
          <Dugme tur={beklemeden ? 'ikincil' : 'birincil'} simge="check" disabled={engel !== null || onayEngeli !== null || karar.isPending} yukleniyor={karar.isPending && karar.variables.sonuc === 'onay'} onClick={() => { ver('onay'); }}>{beklemeden ? 'Beklemeden onayla' : 'Onayla'}</Dugme>
        </div>
      </div>
      {(engel ?? onayEngeli) !== null && <p className="sa-talep-not" role="status">{engel ?? onayEngeli}</p>}
      {hata !== null && <p className="sa-talep-hata" role="alert">{hata}</p>}
      <OnayPenceresi acik={kendiSor} baslik="Kendi talebinizi onaylıyor musunuz?" onayMetni="Onayla"
        onayla={() => { kendiSorYaz(false); yaz('onay'); }} vazgec={() => { kendiSorYaz(false); }}>
        <p>{kendiTalebiMetni(sira === 'planlama')}</p>
        <p><b>{t.no}</b> · {t.baslik}</p>
      </OnayPenceresi>
    </section>
  );
}

// 4557: onaycı teklif fiyatını Talepler tablosundan küçük pencerede onaylar: kararın özeti, kalemler, not, Onayla ve Reddet (ret notu
// zorunlu). Karar Onaylar sayfasındakiyle aynı uçtur; dört göz, vekalet ve sürüm sunucudadır. Talep onayı pencerede değil, talebin
// sayfasındaki bantta verilir (4665, TalepOnayKarari).
// Pencere ortaktır (KararPenceresi); kararın tedarikçisi ve tutarı fiyat gören uçtan okunur, tablo cevabı fiyat taşımaz.
const TL = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tl = (x: string | null | undefined) => (x === null || x === undefined ? '–' : `${TL.format(Number(x))} TL`);
export function useFiyatOnayiPenceresi(): { ac: (t: Talebim, odak?: 'onay' | 'ret') => void; pencere: ReactNode } {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const [t, tYaz] = useState<Talebim | null>(null);
  const [odak, odakYaz] = useState<'onay' | 'ret'>('onay');
  const fiyat = t !== null;
  const ozet = useQuery({
    queryKey: ['satin-alma', 'degerlendirme', t?.id ?? ''],
    queryFn: () => cagri.get('/satin-alma-talepleri/:id/degerlendirme', { parametre: { id: t!.id }, ...SURE }),
    // Pencere yeniden açılınca saklanan eski tutar görünmez: her açılışta baştan okunur.
    enabled: fiyat, staleTime: 0, gcTime: 0,
  });
  const butce = useQuery({
    queryKey: ['satin-alma', 'onay-butcesi'], queryFn: () => cagri.get('/satin-alma-onay-butcesi', SURE), enabled: fiyat, staleTime: 0, gcTime: 0,
  });
  const butceSatir = butceSatirlari(butce.data ?? null, t?.id ?? '');
  const engel = butce.data?.asimiOnaylar === false && butceSatir.some(asiyorMu) ? ASIM_METNI : null;
  const [not, notYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const karar = useMutation({
    mutationFn: ({ talep, sonuc, surum }: { talep: Talebim; sonuc: 'onay' | 'ret'; surum: number }) =>
      cagri.post('/satin-alma-talepleri/:id/karar-onayi', { parametre: { id: talep.id }, govde: { sonuc, notlar: not.trim(), surum }, ...SURE }),
    onSuccess: (_c, { talep, sonuc }) => {
      void qc.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi });
      bildir('tamam', sonuc === 'onay' ? `${talep.no} fiyatı onaylandı; sipariş verilebilir.` : `${talep.no} fiyatı reddedildi; değerlendirmeye döndü.`);
      tYaz(null);
    },
    onError: (h) => { hataYaz(hataIletisi(h, 'Karar kaydedilemedi.')); },
  });
  const ver = (sonuc: 'onay' | 'ret') => {
    if (!t) return;
    if (t.surum === undefined) { hataYaz(SURUMSUZ); return; }
    if (sonuc === 'ret' && !not.trim()) { hataYaz('Ret nedenini Not alanına yazın; talep sahibi görür.'); return; }
    hataYaz(null);
    karar.mutate({ talep: t, sonuc, surum: t.surum });
  };
  const pencere = (
    <KararPenceresi acik={t !== null} kapat={() => tYaz(null)} baslik={t ? `Fiyatı onayla: ${t.no.replaceAll('-', '\u2011')}` : 'Fiyatı onayla'}
      aciklama="Onaylanınca seçilen teklif siparişe hazır olur. Reddedilirse karar değerlendirmeye döner; not satın almacıya gider."
      konu={t && <><b>{t.baslik}</b>{t.talepEdenAdi ? ` · ${t.talepEdenAdi}` : ''}</>}
      ozet={t && <FiyatOzeti yukleniyor={ozet.isFetching} veri={ozet.data ?? null} talep={t} butce={butceSatir} />}
      kalemler={(t?.kalemler ?? []).map((k) => ({ anahtar: k.id ?? k.ad, ad: k.ad, miktar: `${k.miktar ?? '–'} ${k.birim}` }))}
      uyari={engel} odak={odak} hazir={!ozet.isFetching && !butce.isFetching && engel === null} not={not} notYaz={notYaz} hata={hata} gidiyor={karar.isPending ? karar.variables.sonuc : null} ver={ver} />
  );
  return { ac: (x, o = 'onay') => { tYaz(x); odakYaz(o); notYaz(''); hataYaz(null); }, pencere };
}

type Degerlendirme = Awaited<ReturnType<typeof cagri.get<'/satin-alma-talepleri/:id/degerlendirme'>>>;
function FiyatOzeti({ yukleniyor, veri, talep, butce }: { yukleniyor: boolean; veri: Degerlendirme | null; talep: Talebim; butce: readonly ButceSatiri[] }) {
  if (yukleniyor) return <p className="sa-talep-not">Teklifler okunuyor…</p>;
  if (!veri?.karar) return <p className="sa-talep-not">Kararın tutarı okunamadı. <Link className="sa-tl-bag" to={eylemAdresi(talep, 'onay')}>Karşılaştırmayı aç</Link></p>;
  const icerde = veri.teklifler.filter((q) => q.disarida === null && q.tlToplam !== null).map((q) => Number(q.tlToplam));
  const enDusuk = icerde.length ? String(Math.min(...icerde)) : null;
  const fark = enDusuk === null ? null : Number(veri.karar.tlToplam) - Number(enDusuk);
  return (
    <OnayOzeti satirlar={[
      { ad: 'Seçilen tedarikçi', deger: veri.karar.firmalar?.join(', ') || '–' },
      { ad: 'Karar tutarı', sayi: true, deger: <b>{tl(veri.karar.tlToplam)}</b> },
      { ad: 'En düşük teklif', sayi: true, deger: `${tl(enDusuk)}${fark !== null && fark > 0 ? ` (fark ${tl(String(fark)).replace(' ', '\u00a0')})` : ''}` },
      { ad: 'Teklif', deger: `${String(veri.teklifler.length)} firma` },
      ...(veri.karar.basamak ? [{ ad: 'Onay basamağı', deger: veri.karar.basamak }] : []),
      ...butceOzeti(butce),
      { ad: 'Karşılaştırma', deger: <Link className="sa-tl-bag" to={eylemAdresi(talep, 'onay')}>Karşılaştırmayı aç</Link> },
    ]} />
  );
}
