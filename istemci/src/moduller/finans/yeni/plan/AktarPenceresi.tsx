import { useState } from 'react';
import { FormKarti, FormPenceresi, Girdi, Secim } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { yeniIstekKimligi, yenidenDenenebilirMi } from '../../../../ortak/veri/istek-kimligi.ts';
import { aktarmaGovdesi, aktarmaHatalari, aktarmaOzeti, butceMetni, kaynakKurusu, type Aktarma, type AktarmaFormu } from './aktarma-formu.ts';
import { AYLAR, GENEL, GIDER_KALEMLERI, uzunAy, type Hucre } from './yil-butcesi.ts';

const KALEMLER = [{ deger: '', baslik: 'Seçin' }, ...GIDER_KALEMLERI.map(([deger, baslik]) => ({ deger, baslik }))];
const aySecenekleri = (ilk: number) => AYLAR.filter((a) => a >= ilk).map((a) => ({ deger: String(a), baslik: uzunAy(a) }));
const SUNUCU_ALANLARI: Record<string, keyof AktarmaFormu> = { kaynak: 'kaynakKalem', hedef: 'hedefKalem', tutar: 'tutar', aylar: 'bas' };

// Kapatılmış departmandan aktarılır, ona aktarılmaz. Bütçe ve sürüm hep o ankidir: başkası değiştirince bakiye de yenilenir.
export function AktarPenceresi({ hucreler, birimler, ilkAy, surum, kapat, aktar }: {
  hucreler: readonly Hucre[]; birimler: readonly { no: number; ad: string; kapali: boolean }[]; ilkAy: number; surum: number; kapat: () => void;
  aktar: (govde: Aktarma & { surum: number }, istekKimligi: string) => Promise<unknown>;
}) {
  // Cevabı gelmeyen aktarma yazılmış olabilir. Aynısı yeniden istenirse aynı kimlik ve sürümle gider: sunucu ikinci kez aktarmaz.
  const [cevapsiz, cevapsizYaz] = useState<{ icerik: string; surum: number; istekKimligi: string } | null>(null);
  // Cevapsız denemenin tekrarı kalan bütçeye takılmaz: ilk deneme yazıldıysa bakiye zaten düşmüştür.
  const sinir = (x: AktarmaFormu) => (cevapsiz?.icerik === JSON.stringify(x) ? null : kaynakKurusu(hucreler, x));
  const form = useForm<AktarmaFormu>({
    ilk: { kaynakBirim: GENEL, kaynakKalem: '', hedefBirim: GENEL, hedefKalem: '', bas: String(ilkAy), bit: '12', tutar: '' },
    dogrula: (x) => aktarmaHatalari(x, sinir(x)),
    kaydet: async (x) => {
      const icerik = JSON.stringify(x);
      const deneme = cevapsiz?.icerik === icerik ? cevapsiz : { icerik, surum, istekKimligi: yeniIstekKimligi() };
      try {
        await aktar({ surum: deneme.surum, ...aktarmaGovdesi(x) }, deneme.istekKimligi);
      } catch (e) {
        const bilinmiyor = yenidenDenenebilirMi(e);
        cevapsizYaz(bilinmiyor ? deneme : null);
        if (!bilinmiyor) throw e;
        throw new ApiHatasi(0, { kod: 'SUNUCU', mesaj: `${e instanceof ApiHatasi ? hataIletisi(e, 'Aktarılamadı.') : 'Cevap gelmedi.'} Aktarma yazılmış olabilir. Değiştirmeden yeniden basarsanız ikinci kez aktarılmaz.` });
      }
    },
    basarili: kapat,
    hataIletisi: 'Bütçe aktarılamadı.',
    alanEsle: (alan) => SUNUCU_ALANLARI[alan.split('.')[0] ?? ''] ?? null,
  });
  const d = form.degerler, kaynak = sinir(d), hatalar = aktarmaHatalari(d, kaynak);
  // Yanlış yazılan hemen, boş bırakılan kaydetmeye basınca söylenir.
  const hata = (alan: 'kaynakKalem' | 'hedefKalem' | 'tutar') => form.hata(alan) ?? (d[alan].trim() === '' || (alan === 'tutar' && Number(d.tutar) === 0) ? undefined : hatalar[alan]);
  // Tutarın hatası kaynağa ve aylara, hedefin hatası birimlere bağlıdır: onlar değişince eski ileti kalkar.
  const degistir = (yama: Partial<AktarmaFormu>) => { form.degistir({ tutar: d.tutar, hedefKalem: d.hedefKalem, ...yama }); };
  const secimler = (alan: 'kaynakBirim' | 'kaynakKalem' | 'hedefBirim' | 'hedefKalem' | 'bas' | 'bit') => ({ value: d[alan], onChange: (o: { target: { value: string } }) => { degistir({ [alan]: o.target.value }); } });
  const birimSecenekleri = (kapaliDahil: boolean) => [{ deger: GENEL, baslik: 'Şirket geneli' }, ...birimler.filter((b) => kapaliDahil || !b.kapali).map((b) => ({ deger: String(b.no), baslik: b.ad }))];
  const birimAdi = (birim: string) => birimSecenekleri(true).find((x) => x.deger === birim)?.baslik ?? `Departman ${birim}`;
  return (
    <FormPenceresi acik kapat={kapat} baslik="Bütçe aktar" form={form} kaydetMetni="Aktar" yazilanDurur ozetli={{ simge: 'sort', kisa: true, ...aktarmaOzeti(d, hatalar, kaynak, birimAdi) }}>
      <FormKarti simge="sort" baslik="Aktarma">
        <div className="tc-ozf-alanlar tc-fc-aktar">
          <div data-yarim=""><Secim etiket="Nereden, birim" {...secimler('kaynakBirim')} secenekler={birimSecenekleri(true)} /></div>
          <div data-yarim="" data-git="kaynakKalem"><Secim etiket="Nereden, kalem" required {...secimler('kaynakKalem')} hata={hata('kaynakKalem')} secenekler={KALEMLER} /></div>
          <div data-yarim=""><Secim etiket="Nereye, birim" {...secimler('hedefBirim')} secenekler={birimSecenekleri(false)} /></div>
          <div data-yarim="" data-git="hedefKalem"><Secim etiket="Nereye, kalem" required {...secimler('hedefKalem')} hata={hata('hedefKalem')} secenekler={KALEMLER} /></div>
          <div data-yarim="" data-git="bas"><Secim etiket="İlk ay" value={d.bas} hata={form.hata('bas')} onChange={(o) => { degistir({ bas: o.target.value, ...(Number(d.bit) < Number(o.target.value) ? { bit: o.target.value } : {}) }); }} secenekler={aySecenekleri(ilkAy)} /></div>
          <div data-yarim=""><Secim etiket="Son ay" {...secimler('bit')} secenekler={aySecenekleri(Number(d.bas))} /></div>
          <div data-tam="" data-git="tutar"><Girdi etiket="Toplam tutar" required inputMode="decimal" autoComplete="off" value={d.tutar} onChange={(o) => { form.degistir({ tutar: o.target.value }); }} hata={hata('tutar')}
            ipucu={kaynak === null ? 'TL' : kaynak === 0 ? butceMetni(0) : `${butceMetni(kaynak).slice(0, -1)}; aylara bu oranda bölünür.`} /></div>
        </div>
      </FormKarti>
    </FormPenceresi>
  );
}
