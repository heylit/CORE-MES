import { useMemo, useState } from 'react';
import { Dugme, Girdi, OnayPenceresi, Rozet, Secim, useBildirim, type Secenek } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { useForm, type FormDurumu } from '../../../ortak/veri/form.ts';
import { yenidenDenenebilirMi, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { akisHatalari, akisKomutu, aktifHesaplar, bosDegerler, firmaEtiketleri, paraBirimleri, type AkisDegerleri, type Komut, type OlayTuru } from './akislar.ts';
import { tl } from './bicim.ts';
import { HESAP_TURU_ADI, type Hesap, type HazirVeri } from './donustur.ts';
import { gross } from './motor.ts';
import { acikKalemler } from './odeme-plani.ts';
import { kutuMetni } from './sayi-alani.ts';
import { useFinansKomutu, type FinansVerisi } from './veri.ts';

// "Kayıt gir" formlarının ortak parçaları: form durumu ve gönderim, olay seçimine dönüş, firma, para birimi ve çek alanları.

export type FormOlayi = Exclude<OlayTuru, 'cekdurum'>;
export interface KayitFormuOzellikleri { acik: boolean; ilk?: Partial<AkisDegerleri> | undefined; finans: FinansVerisi; kapat: () => void; geri: () => void }

export const GONDER_ETIKETI: Record<FormOlayi, string> = {
  satis: 'Satışı kaydet', alis: 'Alışı kaydet', tahsilat: 'Tahsilatı kaydet', cekal: 'Çeki kaydet', odeme: 'Ödemeyi kaydet', cekver: 'Çeki kaydet',
  sabit: 'Ödemeyi kaydet', banka: 'Bakiyeyi eşitle', virman: 'Aktarımı kaydet', mahsup: 'Mahsup et', avans: 'Mahsup et',
  iadesat: 'İadeyi kaydet', iadealis: 'İadeyi kaydet',
};

// Sunucunun alan adı formdakiyle aynı değil: hata ilgili alanın altına düşsün diye çevrilir.
const SUNUCU_ALANLARI: Record<string, keyof AkisDegerleri> = {
  firmaId: 'party', tutar: 'amount', belgeTarihi: 'date', tarih: 'date', vade: 'due', kdvOrani: 'kdv', hesapId: 'hesap', kur: 'pbKur', aciklama: 'desc', belgeNo: 'fno',
  butceBirimNo: 'birim', butceKalemi: 'kalem', siparisId: 'siparis', sevkiyatIsiId: 'sevk', sevkKalemiId: 'sevk', gercekBakiye: 'gercek', neden: 'aciklama', kaynakHesapId: 'kaynak', hedefHesapId: 'hedef', satisTutari: 'satisTutari', alisTutari: 'alisTutari', principal: 'principal', interest: 'interest',
  satisBelgeId: 'satis', alisBelgeId: 'alis', capraz: 'capraz',
};

/** `yazilan`: kredi taksitinin kaydedilmiş belgeleri. `cevapsiz`: cevabı gelmeyen belge; yazılmış olabilir. `kapat` ve `geri`, yarım kalan taksitte ne yazıldığını söyleyerek çıkar. */
export interface KayitFormu { form: FormDurumu<AkisDegerleri>; kirli: boolean; yazilan: readonly TaksitParcasi[]; cevapsiz: TaksitParcasi | 'tek' | null; kapat: () => void; geri: () => void }
type TaksitParcasi = NonNullable<Komut['parca']>;
const PARCA_ADI: Record<TaksitParcasi, string> = { principal: 'Anapara', interest: 'Faiz' };
// Bu ret işleyiciden gelir: aynı kimlik kayıtlı olsaydı saklı cevap dönerdi, demek belge yazılmamıştır. Oturum, yetki ve sınır reddi bunu söylemez.
const YAZILMADI: readonly string[] = ['GECERSIZ', 'CAKISMA', 'BULUNAMADI'];
const CEVAPSIZ = 'Cevap gelmedi; kayıt yazılmış olabilir. Değiştirmeden yeniden basarsanız ikinci kez yazılmaz.';

export function useKayitFormu(tur: FormOlayi, { ilk, finans, kapat, geri }: Pick<KayitFormuOzellikleri, 'ilk' | 'finans' | 'kapat' | 'geri'>): KayitFormu {
  const { V, motor } = finans;
  const { bildir } = useBildirim();
  const komut = useFinansKomutu();
  // Tekrar korumalı uçta aynı formdan yeniden gönderim tek kayıt açar: kimlik form açılırken üretilir. Taksitin iki belgesi ayrı kimlik taşır.
  const [kimlikler] = useState(() => ({ tek: yeniIstekKimligi(), principal: yeniIstekKimligi(), interest: yeniIstekKimligi() }));
  const [yazilan, yazilanYaz] = useState<readonly TaksitParcasi[]>([]);
  const [acilis] = useState((): AkisDegerleri => ({ ...bosDegerler(tur, motor.bugun), hesap: aktifHesaplar(V)[0]?.id.toString() ?? '', ...ilk }));
  const [cevapsiz, cevapsizYaz] = useState<KayitFormu['cevapsiz']>(null);
  const kayitHatasi = (e: unknown, parca: TaksitParcasi | null, biten: readonly TaksitParcasi[]): unknown => {
    const bas = biten[0] && parca ? `${PARCA_ADI[biten[0]]} yazıldı, ${PARCA_ADI[parca].toLocaleLowerCase('tr')} yazılmadı. ` : '';
    if (yenidenDenenebilirMi(e)) {
      cevapsizYaz(parca ?? 'tek');
      return new ApiHatasi(0, { kod: 'SUNUCU', mesaj: bas ? `${PARCA_ADI[biten[0]!]} yazıldı. ${PARCA_ADI[parca!]} için cevap gelmedi; yazılmış olabilir. Değiştirmeden yeniden basarsanız ikinci kez yazılmaz.` : CEVAPSIZ });
    }
    if (!(e instanceof ApiHatasi)) return e;
    // Kimlik sunucuda başka gövdeyle duruyor: cevapsız kalan ilk deneme yazılmış, sonra form değişmiştir.
    if (cevapsiz && e.govde.kod === 'GECERSIZ' && e.govde.mesaj.includes('istek kimliği')) {
      return new ApiHatasi(0, { kod: 'GECERSIZ', mesaj: 'Cevabı gelmeyen ilk deneme yazılmış; yeni kayıt açılmadı. Formu kapatın, kaydı Kayıtlar\'dan denetleyin.' });
    }
    if (YAZILMADI.includes(e.govde.kod)) cevapsizYaz(null);
    if (parca === null) return e;
    const { alan, ...govde } = e.govde;
    return new ApiHatasi(e.durum, { ...govde, mesaj: bas + govde.mesaj, ...(bas || alan === undefined ? {} : { alan: alan === 'tutar' ? parca : alan }) });
  };
  const form = useForm<AkisDegerleri, unknown>({
    ilk: acilis,
    hataIletisi: 'Kayıt yapılamadı.',
    alanEsle: (alan) => SUNUCU_ALANLARI[alan.split('.')[0] ?? ''] ?? null,
    dogrula: (d) => akisHatalari(tur, d, V, motor),
    kaydet: async (d) => {
      const sonuc = akisKomutu(tur, d, V, motor);
      if ('hata' in sonuc) throw new Error(sonuc.hata);
      const biten = [...yazilan];
      for (const k of sonuc.komutlar) {
        if (k.parca && biten.includes(k.parca)) continue;
        try {
          await komut.mutateAsync({ komutlar: [k], istekKimligi: kimlikler[k.parca ?? 'tek'] });
        } catch (e) {
          throw kayitHatasi(e, k.parca ?? null, biten);
        }
        if (k.parca) { biten.push(k.parca); yazilanYaz([...biten]); cevapsizYaz(null); }
      }
      return sonuc.komutlar.at(-1)?.basari;
    },
    basarili: (ileti) => { bildir('tamam', typeof ileti === 'string' ? ileti : 'Kaydedildi.'); kapat(); },
  });
  const cik = (is: () => void) => () => { if (yazilan.length > 0) bildir('hata', `Kredi taksitinin yalnız ${yazilan.map((x) => PARCA_ADI[x].toLocaleLowerCase('tr')).join(' ve ')} belgesi yazıldı.`); is(); };
  return { form, kirli: JSON.stringify(acilis) !== JSON.stringify(form.degerler), yazilan, cevapsiz, kapat: cik(kapat), geri: cik(geri) };
}

/** "Olay seç" yazılanı siler: pencereyi kapatırken sorulan soru burada da sorulur. Soru formun dışında çizilir. */
export function useOlaySec(kirli: boolean, suruyor: boolean, geri: () => void) {
  const [soruyor, soruyorYaz] = useState(false);
  return {
    dugme: <Dugme className="tc-fy-olay-sec" simge="chev-left" disabled={suruyor} onClick={() => { if (kirli) soruyorYaz(true); else geri(); }}>Olay seç</Dugme>,
    soru: (
      <OnayPenceresi acik={soruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli onayla={geri} vazgec={() => { soruyorYaz(false); }}>
        <p>Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
      </OnayPenceresi>
    ),
  };
}

export interface GovdeOzellikleri {
  tur: FormOlayi;
  d: AkisDegerleri;
  dg: (yama: Partial<AkisDegerleri>) => void;
  hata: (yol: string) => string | undefined;
  V: HazirVeri;
  finans: FinansVerisi;
  side: 'gelir' | 'gider';
}

// Tek seçimli düğme şeridi (prototipte .seg ve .chips): seçili olan aria-pressed taşır.
export function Serit<D extends string>({ etiket, secenekler, secili, sec }: { etiket: string; secenekler: readonly (readonly [D, string])[]; secili: D; sec: (d: D) => void }) {
  return (
    <div className="tc-fy-serit" role="group" aria-label={etiket}>
      <span className="tc-fy-serit-etiket">{etiket}</span>
      <div className="tc-fy-serit-dugmeler">
        {secenekler.map(([d, b]) => (
          <button key={d} type="button" className="tc-fy-serit-dugme" aria-pressed={d === secili} onClick={() => sec(d)}>{b}</button>
        ))}
      </div>
    </div>
  );
}

export const hesapSecenekleri = (V: HazirVeri, turler?: readonly Hesap['tur'][] | null, pb?: string | null): Secenek[] =>
  aktifHesaplar(V, turler).filter((h) => !pb || h.paraBirimi === pb).map((h) => ({ deger: String(h.id), baslik: `${h.ad} · ${HESAP_TURU_ADI[h.tur]} · ${h.paraBirimi}` }));

export function FirmaAlani({ d, dg, hata, V, side, etiket }: GovdeOzellikleri & { etiket: string }) {
  const liste = useMemo(() => firmaEtiketleri(V, side), [V, side]);
  const kimlik = `tc-fy-firmalar-${side}`;
  return (
    <>
      <Girdi etiket={etiket} required list={kimlik} value={d.party} hata={hata('party')} autoComplete="off"
        placeholder="Adını yazın veya listeden seçin" onChange={(e) => dg({ party: e.target.value, secili: [], siparis: '', sevk: '' })} />
      <datalist id={kimlik}>{liste.map((f) => <option key={f} value={f} />)}</datalist>
    </>
  );
}

// `data-git`: özetli formda özet satırı kutuya gider; eski düzende etkisizdir.
export const paraBirimiYamasi = (V: GovdeOzellikleri['V'], pb: string): Pick<AkisDegerleri, 'pb' | 'pbKur'> => ({ pb, pbKur: pb === 'TRY' ? '' : kutuMetni(V.kurlar[pb]?.kur) });
// Siparişten gelen birimin finansta hesabı ve kuru olmayabilir; listede olmasa kutu başka birim gösterirdi.
export function ParaBirimiAlani({ d, dg, hata, V }: GovdeOzellikleri) {
  return (
    <>
      <div data-yarim=""><Secim etiket="Para birimi" value={d.pb} secenekler={[...new Set([...paraBirimleri(V), d.pb])].map((p) => ({ deger: p, baslik: p }))}
        onChange={(e) => dg(paraBirimiYamasi(V, e.target.value))} /></div>
      {d.pb !== 'TRY' && (
        <div data-yarim="" data-git="pbKur"><Girdi etiket={`Kur (1 ${d.pb} = ? TRY)`} required inputMode="decimal" autoComplete="off" value={d.pbKur} hata={hata('pbKur')} onChange={(e) => dg({ pbKur: e.target.value })} /></div>
      )}
    </>
  );
}

export function CekAlanlari({ d, dg, side, senetSecimi }: GovdeOzellikleri & { senetSecimi?: boolean }) {
  return (
    <>
      {d.method !== 'senet' && <div data-yarim=""><Girdi etiket="Banka" value={d.cbank} placeholder="Banka adı" onChange={(e) => dg({ cbank: e.target.value })} /></div>}
      <div data-yarim=""><Girdi etiket="Seri / numara" value={d.cno} onChange={(e) => dg({ cno: e.target.value })} /></div>
      <div data-git="cdue"><Girdi etiket={side === 'gelir' ? 'Çekin / senedin vadesi (paranın bankaya geçeceği gün)' : 'Çekin / senedin vadesi (hesapta para bulunması gereken gün)'}
        type="date" value={d.cdue} onChange={(e) => dg({ cdue: e.target.value })} /></div>
      {senetSecimi && (
        <div data-yarim=""><Secim etiket="Belge türü" value={d.ckind} secenekler={[{ deger: 'Çek', baslik: 'Çek' }, { deger: 'Senet', baslik: 'Senet' }]}
          onChange={(e) => dg({ ckind: e.target.value === 'Senet' ? 'Senet' : 'Çek' })} /></div>
      )}
    </>
  );
}

// Firmanın açık bakiyesi (prototipte partyHint).
export function FirmaIpucu({ d, finans, side }: GovdeOzellikleri) {
  const party = d.party.trim();
  if (!party) return null;
  const acik = acikKalemler(finans.motor, side, party);
  if (!acik.length) return <p className="tc-fy-not">{party} için açık kalem yok.</p>;
  const gec = acik.filter((t) => t.due < finans.motor.bugun);
  return (
    <p className="tc-fy-not">
      Açık {side === 'gelir' ? 'alacak' : 'borç'} {tl(acik.reduce((t, x) => t + gross(x), 0))} ({acik.length} kalem)
      {gec.length > 0 && <> · <Rozet ton="uyari">{gec.length} gecikmiş</Rozet></>}
    </p>
  );
}
