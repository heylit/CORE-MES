import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { IadeNedeni, IadeSevki, IadeSevkleriCevabi, IadeSikayeti, IadeSikayetleriCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Girdi, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { useAlanHatasi } from './alan-hatasi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AramaSecici } from './AramaSecici.tsx';
import { IADE_NEDENI, IADE_NEDENLERI, birimliMiktar, miktarGirdisi, zamanMetni } from './gorunum.ts';
import { hataMetni } from './ortak.tsx';

// Müşteri iadesi (4892): belge müşterisiyle, kalem parçanın geldiği sevkle ve nedeniyle girer; asıl lot, emir ve sipariş sevkten okunur.
export interface IadeMusterisi { id: number; ad: string }
// iadeSevki: '' seçilmedi, SEVK_YOK "sevk bulunamadı", yoksa sevk çıkışının kimliği. iadeSikayeti: önceden açılmış şikâyetin kimliği; '' yok.
export interface IadeAlanlari { iadeNedeni?: '' | IadeNedeni; iadeSevki?: string; iadeAciklama?: string; iadeSikayeti?: string }
export const SEVK_YOK = 'yok';
export const IADE_ALANLARI_BOS = { iadeNedeni: '', iadeSevki: '', iadeAciklama: '', iadeSikayeti: '' } as const satisfies IadeAlanlari;

export function iadeGirdisi(s: IadeAlanlari): Pick<MalKabulGovdesi['satirlar'][number], 'iade'> {
  if (!s.iadeNedeni || !s.iadeSevki) return {};
  const aciklama = s.iadeAciklama?.trim() ?? '';
  return { iade: { neden: s.iadeNedeni, sevkHareketId: s.iadeSevki === SEVK_YOK ? null : Number(s.iadeSevki), ...(aciklama ? { aciklama } : {}), ...(s.iadeSikayeti ? { sikayetKimligi: s.iadeSikayeti } : {}) } };
}
const aciklamaGerekMi = (s: IadeAlanlari): boolean => s.iadeSevki === SEVK_YOK || s.iadeNedeni === 'diger';

// Kaydı durduran ilk eksik; sıfır yazılan (gelmeyen) kalem sorulmaz.
export function iadeEksigi(musteri: IadeMusterisi | null, satirlar: readonly (IadeAlanlari & { miktar: string })[]): string | null {
  const gelen = satirlar.map((s, i) => ({ s, i })).filter(({ s }) => s.miktar.trim() === '' || Number(miktarGirdisi(s.miktar)) !== 0);
  if (gelen.length === 0) return null;
  if (musteri === null) return 'İadeyi gönderen müşteriyi seçin.';
  for (const { s, i } of gelen) {
    const eksik = !s.iadeSevki ? 'geldiği sevki seçin; bulamadıysanız "Sevk bulunamadı" deyin.' : !s.iadeNedeni ? 'iade nedenini seçin.'
      : aciklamaGerekMi(s) && !s.iadeAciklama?.trim() ? 'açıklama yazın.' : null;
    if (eksik) return `Kalem ${String(i + 1)}: ${eksik}`;
  }
  return null;
}

export function IadeMusterisiSecici({ deger, degistir }: { deger: IadeMusterisi | null; degistir: (m: IadeMusterisi | null) => void }) {
  const [metin, setMetin] = useState('');
  const q = metin.trim();
  const f = useQuery({ queryKey: anahtarlar.liste('iade-musterisi', { ara: q }), queryFn: () => api.get<FirmaSecimCevabi>(`/musteri-tedarikci/firmalar/secim${sorguMetni({ ara: q, tur: 'musteri' })}`), enabled: deger === null && q.length >= 2 });
  const bulunan = deger === null && q.length >= 2 ? f.data?.firmalar ?? [] : [];
  const ipucu = deger !== null ? 'Değiştirmek için yazın.' : q.length < 2 ? 'Müşterinin adını ya da kodunu yazın.'
    : f.isError ? hataMetni(f.error) : f.isPending ? 'Aranıyor…' : bulunan.length === 0 ? 'Eşleşen müşteri yok.' : 'Listeden müşteriyi seçin.';
  // Yazılıp seçilmeyen ad silinir ve Enter formu göndermez: belge, alanda yazan ama seçilmemiş müşteriye gidiyor sanılmasın.
  const secilmedi = deger === null && q !== '';
  return (
    <div onBlur={() => { if (secilmedi) setMetin(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && secilmedi) e.preventDefault(); }}>
      <AramaSecici etiket="Müşteri" deger={metin} zorunlu ipucu={ipucu} yerTutucu="Kod ya da ad" secili={deger?.ad ?? null}
        degistir={(v) => { setMetin(v); if (deger !== null) degistir(null); }}
        secildi={(x) => { setMetin(''); degistir({ id: Number(x.deger), ad: x.baslik }); }}
        secenekler={bulunan.slice(0, 8).map((x) => ({ deger: String(x.id), baslik: x.ad, alt: x.kod ?? '' }))} />
    </div>
  );
}

const sevkEtiketi = (x: IadeSevki, birim: string | null): string => [
  zamanMetni(x.zaman), x.irsaliyeNo && `irsaliye ${x.irsaliyeNo}`, x.siparisNo && `sipariş ${x.siparisNo}`, x.partiEtiketi && `lot ${x.partiEtiketi}`, `kalan ${birimliMiktar(x.kalan, birim)}`,
  x.musteriBelli ? null : 'müşterisi kayıtta yok',
].filter(Boolean).join(' · ');

export function sevkBilgisi(x: IadeSevki): string {
  return [`Lot ${x.partiEtiketi ?? 'bilinmiyor'}`, x.parcaRevizyonu && `Rev ${x.parcaRevizyonu}`, x.emirNo && `Emir ${x.emirNo}`, x.siparisNo && `Sipariş ${x.siparisNo}`, x.irsaliyeNo && `İrsaliye ${x.irsaliyeNo}`].filter(Boolean).join(' · ');
}

const sikayetEtiketi = (x: IadeSikayeti, birim: string | null): string => [
  x.no, x.tarih && tarihMetni(x.tarih), x.miktar !== null && birimliMiktar(String(x.miktar), birim), x.parcaNo === null && 'parça no yazılmamış', x.tanim,
].filter(Boolean).join(' · ');

// Müşteri parçadan önce şikâyet ettiyse iade o kayda bağlanır. Açık şikâyet yoksa alan çıkmaz: kabulde ek soru olmasın.
function SikayetSecimi({ s, sorgu, acik, birim, degistir }: {
  s: IadeAlanlari; sorgu: { malzemeId: number; firmaId: number; duzeltilenId?: number }; acik: boolean; birim: string | null; degistir: (d: IadeAlanlari) => void;
}) {
  const q = useQuery({ queryKey: anahtarlar.liste('iade-sikayetleri', sorgu), queryFn: () => api.get<IadeSikayetleriCevabi>(`/stok/iade-sikayetleri${sorguMetni(sorgu)}`), enabled: acik });
  const l = q.data?.satirlar;
  const secili = l?.find((x) => x.kimlik === s.iadeSikayeti);
  const dustu = l !== undefined && !!s.iadeSikayeti && secili === undefined;
  useEffect(() => { if (dustu) degistir({ iadeSikayeti: '' }); }, [dustu]);
  if (q.isError) return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Açık müşteri şikâyetleri okunamadı: {hataMetni(q.error)}</p>;
  if (l === undefined || l.length === 0) return null;
  return (
    <div className="tc-stok-tam">
      <Secim etiket="Bu iade için açılmış müşteri şikâyeti" value={dustu ? '' : s.iadeSikayeti ?? ''} onChange={(e) => degistir({ iadeSikayeti: e.target.value })}
        bosSecenek="Yok" ipucu={secili ? 'İade bu kayda bağlanır, yeni uygunsuzluk açılmaz. Kaydı kalite kapatır.' : `${String(l.length)} açık şikâyet var; bu parça içinse seçin.`}
        secenekler={l.map((x) => ({ deger: x.kimlik, baslik: sikayetEtiketi(x, birim) }))} />
      {secili && <p className="tc-stok-bilgi">{secili.tanim || 'Şikâyetin tanımı yazılmamış.'}</p>}
      {secili && !secili.musteriBelli && <p className="tc-stok-bilgi tc-stok-bilgi-uyari">Şikâyetin müşterisi kayıtta ayrı yazmaz; bu müşterinin olduğundan emin olun.</p>}
    </div>
  );
}

export function IadeKalemi({ s, malzemeId, birim, musteri, duzeltilenId, degistir }: {
  s: IadeAlanlari & { miktar: string; sonKullanma: string }; malzemeId: number; birim: string | null; musteri: IadeMusterisi | null; duzeltilenId: number | null;
  degistir: (d: IadeAlanlari & { sonKullanma?: string }) => void;
}) {
  const hata = useAlanHatasi();
  const sorgu = { malzemeId, firmaId: musteri?.id ?? 0, ...(duzeltilenId === null ? {} : { duzeltilenId }) };
  const q = useQuery({ queryKey: anahtarlar.liste('iade-sevkleri', sorgu), queryFn: () => api.get<IadeSevkleriCevabi>(`/stok/iade-sevkleri${sorguMetni(sorgu)}`), enabled: malzemeId > 0 && musteri !== null });
  const l = q.data?.satirlar;
  const secili = l?.find((x) => String(x.hareketId) === s.iadeSevki);
  // Kart ya da müşteri değişince, taslak eskiyince ya da sevkin tamamı iade alınınca seçili sevk listede olmaz; seçim düşer.
  const dustu = l !== undefined && !!s.iadeSevki && s.iadeSevki !== SEVK_YOK && secili === undefined;
  useEffect(() => { if (dustu) degistir({ iadeSevki: '' }); }, [dustu]);
  const sec = (v: string): void => {
    const yeni = l?.find((x) => String(x.hareketId) === v);
    // Son kullanma tarihi sevkten önerilir; kişinin yazdığı tarih ezilmez.
    const onerilmis = s.sonKullanma === '' || s.sonKullanma === secili?.sonKullanma;
    degistir({ iadeSevki: v, ...(onerilmis ? { sonKullanma: yeni?.sonKullanma ?? '' } : {}) });
  };
  const fazla = secili !== undefined && s.miktar !== '' && Number(miktarGirdisi(s.miktar)) > Number(secili.kalan);
  const ipucu = musteri === null ? 'Önce müşteriyi seçin.' : malzemeId === 0 ? 'Önce malzemeyi seçin.' : q.isError ? hataMetni(q.error) : q.isPending ? 'Sevkler okunuyor…'
    : l?.length === 0 ? 'Bu müşteriye bu malzemeden iade alınabilecek sevk yok.' : q.data?.sinirda ? 'En yeni sevkler listelenir; daha eskisi için "Sevk bulunamadı" deyip açıklamaya yazın.' : undefined;
  return (
    <div className="tc-stok-tam tc-stok-iki">
      <div className="tc-stok-tam">
        <Secim etiket="Hangi sevkten geldi?" {...hata('iade.sevkHareketId')} required value={dustu ? '' : s.iadeSevki ?? ''} onChange={(e) => sec(e.target.value)} bosSecenek="Seçin" disabled={l === undefined && !q.isError && s.iadeSevki !== SEVK_YOK} {...(ipucu ? { ipucu } : {})}
          secenekler={[...(l ?? []).map((x) => ({ deger: String(x.hareketId), baslik: sevkEtiketi(x, birim) })), { deger: SEVK_YOK, baslik: 'Sevk bulunamadı' }]} />
      </div>
      {secili && (
        <p className="tc-stok-tam tc-stok-bilgi"><span>{sevkBilgisi(secili)} · kalan {birimliMiktar(secili.kalan, birim)}{secili.sonKullanma && ` · SKT ${tarihMetni(secili.sonKullanma)}`}</span>
          {!secili.musteriBelli && <strong>Bu sevkin müşterisi kayıtta yok; bu müşteriye gittiğinden emin olun.</strong>}</p>
      )}
      {fazla && <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Bu sevkten en çok {birimliMiktar(secili.kalan, birim)} iade alınabilir; ötesi başka sevkten geldiyse ayrı kalem girin.</p>}
      <Secim etiket="İade nedeni" {...hata('iade.neden')} required value={s.iadeNedeni ?? ''} onChange={(e) => degistir({ iadeNedeni: e.target.value as '' | IadeNedeni })} bosSecenek="Seçin"
        ipucu={s.iadeSikayeti ? undefined : s.iadeNedeni === 'yanlis_fazla' ? 'Uygunsuzluk yalnız kontrolde kusur çıkarsa açılır.' : s.iadeNedeni ? 'Uygunsuzluk kaydı kabulle birlikte açılır.' : undefined}
        secenekler={IADE_NEDENLERI.map((n) => ({ deger: n, baslik: IADE_NEDENI[n] }))} />
      <Girdi etiket="İade açıklaması" {...hata('iade.aciklama')} value={s.iadeAciklama ?? ''} maxLength={500} required={aciklamaGerekMi(s)} onChange={(e) => degistir({ iadeAciklama: e.target.value })}
        ipucu={s.iadeSevki === SEVK_YOK ? 'Nereden geldiğini ve etiketindeki bilgiyi yazın.' : undefined} />
      <SikayetSecimi s={s} sorgu={sorgu} acik={malzemeId > 0 && musteri !== null} birim={birim} degistir={degistir} />
    </div>
  );
}
