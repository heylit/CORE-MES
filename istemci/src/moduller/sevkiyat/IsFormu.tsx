// Yeni iş ya da iş düzenleme. Ekran eksik alanı ve okunamayan sayıyı durdurur; iş kuralları sunucudadır.
import { useState } from 'react';
import type { Arac, Bekleyen, Is, IsGovdesi, IsTuru, Nokta, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Bant, FormKarti, FormPenceresi, Girdi, Secim, useBildirim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { useFormKimligi } from '../../ortak/veri/form-kimligi.ts';
import { IS_TURLERI, IS_TURU_ACIKLAMASI, IS_TURU_ADI, miktarMetni, NOKTA_TURLERI, NOKTA_TURU_ADI, sayiMetni, tarihMetni } from './bicim.ts';
import { fazlaOnayiSatirlari, useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
import { kutuMetni, kutuSayisi, sayiHatasi } from './form-sayi.ts';
import { useIsKomutu } from './veri.ts';

interface Taslak {
  tarih: string; tur: IsTuru; alisNoktasiId: string; birakisNoktasiId: string; agirlikKilogram: string; paletSayisi: string; durakSuresiDakika: string;
  alisEnErken: string; alisEnGec: string; birakisEnErken: string; birakisEnGec: string; belgeNo: string; aciklama: string; sabitAracId: string;
}
const taslakOf = (is: Is | null, tarih: string): Taslak => ({
  tarih: is?.istenenTarih ?? tarih, tur: is?.tur ?? 'teslimat',
  alisNoktasiId: is?.alisNoktasiId?.toString() ?? '', birakisNoktasiId: is?.birakisNoktasiId?.toString() ?? '',
  agirlikKilogram: kutuMetni(is?.agirlikKilogram), paletSayisi: is?.paletSayisi?.toString() ?? '', durakSuresiDakika: is?.durakSuresiDakika?.toString() ?? '',
  alisEnErken: is?.alisEnErken ?? '', alisEnGec: is?.alisEnGec ?? '', birakisEnErken: is?.birakisEnErken ?? '', birakisEnGec: is?.birakisEnGec ?? '',
  belgeNo: is?.belgeNo ?? '', aciklama: is?.aciklama ?? '', sabitAracId: is?.sabitAracId?.toString() ?? '',
});
// Bekleme listesindeki kaydın işe çevrilirken ilk hâli: gidişte firmanın noktasına teslimat, gelişte firmadan alım; ürünün firması
// siparişin müşterisidir, siparişsiz üründe noktayı planlayıcı seçer. Yükü ve günü o verir. Liste okunduktan sonra firmaya açılan nokta da seçili gelir (3925): kaydın noktası
// boşsa firmanın aktif noktası nokta listesinden alınır.
export const bekleyenTaslagi = (b: Bekleyen, tarih: string, noktalar: readonly Nokta[]): Taslak => {
  const t = taslakOf(null, b.istenenTarih !== null && b.istenenTarih > tarih ? b.istenenTarih : tarih);
  const firmaNoktasi = b.firmaId === null ? undefined : noktalar.find((n) => n.aktif && n.tur !== 'fabrika' && n.firmaId === b.firmaId);
  const nokta = (b.noktaId ?? firmaNoktasi?.id)?.toString() ?? '';
  const ne = [b.malzemeAd, b.adet === null ? null : miktarMetni(b.adet, b.birim)].filter(Boolean).join(' · ');
  return { ...t, tur: b.yon === 'gelis' ? 'alim' : 'teslimat', ...(b.yon === 'gelis' ? { alisNoktasiId: nokta } : { birakisNoktasiId: nokta }), belgeNo: b.emirNo ?? b.talepNo ?? '', aciklama: ne };
};
const kimlikYaDaNull = (x: string) => (x === '' ? null : Number(x));
const metinYaDaNull = (x: string) => (x.trim() === '' ? null : x);

function isGovdesi(t: Taslak): IsGovdesi {
  const alisVar = t.tur !== 'teslimat', birakisVar = t.tur !== 'alim';
  return {
    tarih: t.tarih, tur: t.tur,
    alisNoktasiId: alisVar ? kimlikYaDaNull(t.alisNoktasiId) : null, birakisNoktasiId: birakisVar ? kimlikYaDaNull(t.birakisNoktasiId) : null,
    agirlikKilogram: kutuSayisi(t.agirlikKilogram), paletSayisi: kutuSayisi(t.paletSayisi), durakSuresiDakika: kutuSayisi(t.durakSuresiDakika),
    alisEnErken: alisVar ? metinYaDaNull(t.alisEnErken) : null, alisEnGec: alisVar ? metinYaDaNull(t.alisEnGec) : null,
    birakisEnErken: birakisVar ? metinYaDaNull(t.birakisEnErken) : null, birakisEnGec: birakisVar ? metinYaDaNull(t.birakisEnGec) : null,
    belgeNo: metinYaDaNull(t.belgeNo), aciklama: metinYaDaNull(t.aciklama), sabitAracId: kimlikYaDaNull(t.sabitAracId),
  };
}

// Var olan işin gövdesi (tek alanı değiştirmek için, ör. sabit araç).
export const isinGovdesi = (is: Is): IsGovdesi => isGovdesi(taslakOf(is, is.istenenTarih));

// Noktalar türe göre sıralanır; tür adı seçenekte yazılır (ortak seçim alanında grup yok).
const noktaSecenekleri = (noktalar: readonly Nokta[]) =>
  NOKTA_TURLERI.filter((t) => t !== 'fabrika').flatMap((tur) => noktalar.filter((n) => n.tur === tur).map((n) => ({ deger: String(n.id), baslik: `${n.ad} · ${NOKTA_TURU_ADI[tur]}` })));
const TUR_SECENEKLERI = IS_TURLERI.map((t) => ({ deger: t, baslik: IS_TURU_ADI[t] }));

// Sabit aracın kapasitesini aşan iş kaydedilir ama dağıtımda havuzda kalır; kullanıcı bunu kaydetmeden görsün.
export function sabitAracUyarisi(t: Pick<Taslak, 'sabitAracId' | 'agirlikKilogram' | 'paletSayisi'>, araclar: readonly Arac[]): string | undefined {
  const arac = araclar.find((a) => String(a.id) === t.sabitAracId);
  if (!arac) return undefined;
  const kg = kutuSayisi(t.agirlikKilogram) ?? 0, palet = kutuSayisi(t.paletSayisi) ?? 0, kapasiteKg = Number(arac.kapasiteKilogram);
  const asan = [kg > kapasiteKg ? `${kapasiteKg.toLocaleString('tr-TR')} kg` : null, palet > arac.kapasitePalet ? `${arac.kapasitePalet} palet` : null].filter(Boolean);
  return asan.length ? `${arac.ad} kapasitesini aşıyor (${asan.join(', ')}); bu araçla dağıtılamaz, iş havuzda kalır.` : undefined;
}

// Kullanımdan kalkmış nokta kutuda boş görünür ama giderdi: adıyla yazılır, iş onunla kaydedilmez.
const eskiNokta = (id: string, noktalar: readonly Nokta[]) => { const n = noktalar.find((x) => String(x.id) === id); return n?.aktif === true ? null : `Kullanılmıyor: ${n?.ad ?? 'eski nokta'}`; };

function isHatalari(t: Taslak, noktalar: readonly Nokta[], paletDurakta: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  const nokta = (alan: 'alisNoktasiId' | 'birakisNoktasiId') => { if (t[alan] === '') h[alan] = 'Nokta seçin.'; else if (eskiNokta(t[alan], noktalar) !== null) h[alan] = 'Bu nokta artık kullanılmıyor; başka nokta seçin.'; };
  if (t.tur !== 'teslimat') nokta('alisNoktasiId');
  if (t.tur !== 'alim') nokta('birakisNoktasiId');
  if (t.tarih === '') h.tarih = 'Günü seçin.';
  const kg = sayiHatasi(t.agirlikKilogram, { ornek: '40 ya da 40,5', sifir: true, enCok: 100_000 }), dakika = sayiHatasi(t.durakSuresiDakika, { ornek: '15', sifir: true, enCok: 240, tam: true });
  const palet = paletDurakta ? undefined : sayiHatasi(t.paletSayisi, { ornek: '2', sifir: true, enCok: 100, tam: true });
  if (kg !== undefined) h.agirlikKilogram = kg;
  if (palet !== undefined) h.paletSayisi = palet;
  if (dakika !== undefined) h.durakSuresiDakika = dakika;
  return h;
}

function isOzeti(t: Taslak, h: Readonly<Record<string, string>>, o: { noktalar: readonly Nokta[]; arac: string | null; aracAsiyor: boolean; palet: string | null }): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const noktaSatiri = (ad: string, git: 'alisNoktasiId' | 'birakisNoktasiId'): FormOzetSatiri => ({ ad, git, zorunlu: true, deger: h[git] === undefined ? o.noktalar.find((n) => String(n.id) === t[git])?.ad ?? null : null });
  // Boş ve sıfır ağırlık sunucuda "bilinmiyor"dur; sıfır palet bilinen sayıdır.
  const yuk = (ad: string, git: 'agirlikKilogram' | 'paletSayisi', deger: string | null): FormOzetSatiri => (h[git] !== undefined ? { ad, git, deger: null, zorunlu: true } : deger === null ? { ad, git, deger: 'bilinmiyor', yon: 'ayni' } : { ad, git, deger });
  const kg = kutuSayisi(t.agirlikKilogram), palet = kutuSayisi(t.paletSayisi), gun = t.tarih === '' ? null : tarihMetni(t.tarih);
  return {
    sonuc: [IS_TURU_ADI[t.tur], gun].filter(Boolean).join(', '),
    satirlar: [
      ...(t.tur === 'teslimat' ? [] : [noktaSatiri('Alış', 'alisNoktasiId')]),
      ...(t.tur === 'alim' ? [] : [noktaSatiri(t.tur === 'teslimat' ? 'Teslim' : 'Bırakış', 'birakisNoktasiId')]),
      { ad: 'Gün', git: 'tarih', zorunlu: true, deger: gun },
      yuk('Ağırlık', 'agirlikKilogram', kg === null || kg === 0 ? null : `${sayiMetni(kg)} kg`),
      yuk('Palet', 'paletSayisi', o.palet ?? (palet === null ? null : `${String(palet)} palet`)),
      ...(h.durakSuresiDakika === undefined ? [] : [{ ad: 'Süre', git: 'durakSuresiDakika', zorunlu: true, deger: null }]),
      { ad: 'Sabit araç', git: 'sabitAracId', deger: o.arac, ...(o.aracAsiyor ? { yon: 'artis' as const } : {}) },
    ],
  };
}

export function IsFormu({ is, bekleyen = null, kalemler = [], durakPaletiGecerli = false, tarih, noktalar, araclar, kapat }: {
  // durakPaletiGecerli: durağa girilen sayı bugün geçerli; yalnız durağından değişir. Kalemi ayrılmış durağın işi kendi sayısını alır.
  is: Is | null; bekleyen?: Bekleyen | null; kalemler?: readonly TumIsSatiri[]; durakPaletiGecerli?: boolean; tarih: string; noktalar: readonly Nokta[]; araclar: readonly Arac[]; kapat: () => void;
}) {
  const [acilis, acilisYaz] = useState<Taslak>(() => (bekleyen ? bekleyenTaslagi(bekleyen, tarih, noktalar) : taslakOf(is, tarih)));
  const komut = useIsKomutu(), kimlikle = useFormKimligi({ yalin: 'iş', belirtili: 'işi' });
  const fazlaSevk = useFazlaSevkOnayi();
  const onaylar = kalemler.flatMap(fazlaOnayiSatirlari);
  const { bildir } = useBildirim();
  const secenekler = noktaSecenekleri(noktalar.filter((n) => n.aktif && n.tur !== 'fabrika'));
  const durakPaleti = (t: Taslak) => (durakPaletiGecerli && t.tur !== 'aktarma' ? is?.durakPaleti ?? null : null);
  const hatalari = (t: Taslak) => isHatalari(t, noktalar, durakPaleti(t) !== null);
  const form = useForm<Taslak, { uyarilar?: readonly string[] } | null>({
    ilk: acilis,
    hataIletisi: 'İş kaydedilemedi.',
    dogrula: hatalari,
    // Fazla sevk onayından vazgeçilirse null: hiçbir şey yazılmamıştır, form yazılanla durur.
    kaydet: (d) => {
      const govde = isGovdesi(d);
      if (is) return komut.mutateAsync({ tur: 'guncelle', id: is.id, govde: { ...govde, surum: is.surum } });
      if (bekleyen) return fazlaSevk.sor((fazlaOnayi) => komut.mutateAsync({ tur: 'ise-cevir', bekleyenId: bekleyen.id, govde: { ...govde, fazlaOnayi } }));
      return kimlikle((formKimligi) => komut.mutateAsync({ tur: 'ekle', govde, formKimligi }));
    },
    basarili: (c, d) => {
      if (c === null) return;
      bildir('tamam', is ? 'İş kaydedildi.' : 'İş sevkiyat havuzuna eklendi.');
      for (const u of c.uyarilar ?? []) bildir('uyari', u);
      if (is || bekleyen) { kapat(); return; }
      const siradaki = taslakOf(null, d.tarih);
      acilisYaz(siradaki);
      form.sifirla(siradaki);
    },
  });
  const t = form.degerler, palet = durakPaleti(t), arac = araclar.find((a) => String(a.id) === t.sabitAracId), uyari = sabitAracUyarisi(t, araclar);
  const noktaVeSaat = (onek: 'alis' | 'birakis', ad: string) => {
    const alan = `${onek}NoktasiId` as const, eski = t[alan] === '' ? null : eskiNokta(t[alan], noktalar);
    return (
      <div className="tc-ozf-alanlar">
        <div data-ucte="" className="tc-sevkiyat-nokta" data-git={alan}><Secim etiket={`${ad} noktası`} required bosSecenek="Seçin…" secenekler={eski === null ? secenekler : [{ deger: t[alan], baslik: eski }, ...secenekler]} {...form.alan(alan)} /></div>
        <div data-ucte="" className="tc-sevkiyat-saat"><Girdi etiket={`${ad} en erken`} type="time" {...form.alan(`${onek}EnErken`)} /></div>
        <div data-ucte="" className="tc-sevkiyat-saat"><Girdi etiket={`${ad} en geç`} type="time" {...form.alan(`${onek}EnGec`)} /></div>
      </div>
    );
  };
  return (
    <>
      <FormPenceresi acik kapat={kapat} baslik={is ? 'İşi düzenle' : bekleyen ? 'İşe çevir' : 'Yeni iş'} form={form} kaydetMetni={is ? 'Kaydet' : 'Havuza ekle'} kirli={JSON.stringify(t) !== JSON.stringify(acilis)}
        ozetli={{ simge: 'truck', yanda: true, ...isOzeti(t, hatalari(t), { noktalar, arac: arac?.ad ?? (t.sabitAracId === '' ? null : 'kullanılmayan araç'), aracAsiyor: uyari !== undefined, palet: palet && 'durakta girildi' }) }}>
        <FormKarti simge="truck" baslik="İş, yük ve araç">
          <div className="tc-ozf-alanlar">
            <div><Secim etiket="İş türü" ipucu={IS_TURU_ACIKLAMASI[t.tur]} secenekler={TUR_SECENEKLERI} value={t.tur} hata={form.hata('tur')} onChange={(e) => { form.degistir({ tur: e.target.value as IsTuru }); }} /></div>
            <div data-git="tarih"><Girdi etiket="İstenen gün" ipucu="O güne kadar planlanmazsa sonraki günlerin havuzunda gecikmiş görünür" type="date" required {...form.alan('tarih')} /></div>
          </div>
          {t.tur !== 'teslimat' && noktaVeSaat('alis', 'Alış')}
          {t.tur !== 'alim' && noktaVeSaat('birakis', t.tur === 'teslimat' ? 'Teslim' : 'Bırakış')}
          <div className="tc-ozf-alanlar">
            <div data-ucte="" className="tc-sevkiyat-yarim" data-git="agirlikKilogram"><Girdi etiket="Ağırlık (kg)" ipucu="Boş: bilinmiyor" inputMode="decimal" autoComplete="off" {...form.alan('agirlikKilogram')} /></div>
            <div data-ucte="" className="tc-sevkiyat-yarim" data-git="paletSayisi">{palet !== null
              ? <Girdi etiket="Palet" ipucu={`${String(palet.kalem)} kalem için ${String(palet.toplam)} palet; durakta değişir`} disabled value="Durakta girildi" />
              : <Girdi etiket="Palet" ipucu="Boş: bilinmiyor" inputMode="numeric" autoComplete="off" {...form.alan('paletSayisi')} />}</div>
            <div data-ucte="" className="tc-sevkiyat-yarim" data-git="durakSuresiDakika"><Girdi etiket="Yükleme/boşaltma (dk)" inputMode="numeric" autoComplete="off" placeholder="Noktanın süresi" {...form.alan('durakSuresiDakika')} /></div>
            <div data-yarim=""><Girdi etiket="Belge no" maxLength={60} {...form.alan('belgeNo')} /></div>
            <div data-git="sabitAracId"><Secim etiket="Sabit araç" bosSecenek="Yok (dağıtım seçer)" secenekler={[...(t.sabitAracId !== '' && arac === undefined ? [{ deger: t.sabitAracId, baslik: 'Kullanılmayan araç' }] : []), ...araclar.map((a) => ({ deger: String(a.id), baslik: a.ad }))]} {...form.alan('sabitAracId')} /></div>
            {uyari !== undefined && <div data-tam=""><Bant ton="uyari">{uyari}</Bant></div>}
            <div data-tam=""><Girdi etiket="Açıklama" maxLength={400} {...form.alan('aciklama')} /></div>
          </div>
          {onaylar.map((x) => <p key={x.zaman} className="tc-sevkiyat-ince">Fazla sevk onayı: <b>{x.adet}</b> (sipariş {x.siparis}) · {x.kisi} · {x.zaman}</p>)}
        </FormKarti>
      </FormPenceresi>
      {fazlaSevk.pencere}
    </>
  );
}
