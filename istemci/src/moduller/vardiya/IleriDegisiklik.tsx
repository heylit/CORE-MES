import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { IleriListesi, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { AcilirBolum, Dugme, DurumKutusu, OnayPenceresi, Pencere, Rozet, SabitEylem, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { SatirListesi, anYaz, useGunTaslagi, type Icerik, type TaslakDegistir } from './DuzenTaslagi.tsx';
import { bekleyenleriBul, gunYaz, gunleriYaz, ileriHatasi, satirMetni } from './taslak.ts';
import type { DuzenTaslagi } from './taslak-deposu.ts';
import { useIleriListesi } from './veri.ts';
import { TarihGirdisi } from './ZamanAlani.tsx';

const YOL = '/vardiya-ileri-degisiklikleri';
type Degisiklik = IleriListesi['degisiklikler'][number];

function kayitMetni(d: Degisiklik, x: Degisiklik['satirlar'][number], vardiyalar: TakvimCevabi['vardiyalar']): string {
  if (x.satir === null) return `Kayıt ${String(x.id)} okunamadı`;
  return `${satirMetni(x.satir, x.hedefAd, vardiyalar)}${d.durum === 'bekliyor' && !x.uygulanir ? ' (bu hâliyle uygulanmaz)' : ''}`;
}

function nedenMetni(d: Degisiklik): string {
  if (d.satirlar.some((x) => x.satir === null)) return 'Kayıt eski biçimde olduğu için uygulanamadı. Düzen değişmedi; gerekiyorsa yeniden gir.';
  return `Kaydın kendisi ya da vardiyası silinmiş veya kullanımdan çıkarılmış. ${d.durum === 'islenemedi' ? 'Düzen değişmedi; gerekiyorsa yeniden gir.' : 'Vardiya yeniden kullanıma açılırsa uygulanır.'}`;
}

// Bekleyen değişiklikler. ozet: bugünkü düzenin üstünde, yalnız kayıt varsa; birden çok kayıt düzeni aşağı itmesin diye kapalı başlar.
const OZET_SATIRI = 3;
export function BekleyenDegisiklikler({ vardiyalar, ozet = false }: { vardiyalar: TakvimCevabi['vardiyalar']; ozet?: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useIleriListesi();
  const [secili, seciliYaz] = useState<Degisiklik | null>(null);
  const iptal = useMutation({
    mutationFn: (d: Degisiklik) => api.post<IleriListesi>(`${YOL}/iptal`, { kayitlar: d.satirlar.map(({ id, surum }) => ({ id, surum })) }),
    onSuccess: () => { bildir('tamam', 'Bekleyen değişiklik iptal edildi.'); },
    onError: (e) => bildir('hata', hataIletisi(e, 'İptal edilemedi.')),
    // Reddedilen iptalde de liste yenilenir: kaydı başkası iptal etmiş ya da günü gelmiş olabilir.
    onSettled: async () => { seciliYaz(null); await istemci.invalidateQueries({ queryKey: ['vardiya'] }); },
  });
  const kayitlar = liste.data?.degisiklikler ?? [];
  if (ozet && kayitlar.length === 0 && !liste.isError) return null;
  const ilk = kayitlar.find((d) => d.durum === 'bekliyor');
  const uygulanamayan = kayitlar.filter((d) => d.durum === 'islenemedi').length;
  const govde = liste.isPending ? <DurumKutusu durum="yukleniyor" /> : liste.isError ? <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />
    : kayitlar.length === 0 ? <p className="tc-vr-ipucu">İleri tarihli değişiklik yok.</p> : (
      <ul className="tc-vr-duzeltmeler">
        {kayitlar.map((d) => (
          <li key={d.satirlar[0]!.id} className="tc-vr-kart" aria-label={`${gunYaz(d.ilkGun)} değişikliği`}>
            <div className="tc-vr-baslik-satiri">
              <strong>{gunYaz(d.ilkGun)} gününden itibaren</strong>
              {d.durum === 'islenemedi' && <Rozet ton="hata">Uygulanamadı</Rozet>}
              {d.iptalEdilebilir && <Dugme simge="x" onClick={() => seciliYaz(d)}>İptal et</Dugme>}
            </div>
            <SatirListesi metinler={d.satirlar.map((x) => kayitMetni(d, x, vardiyalar))} {...(ozet ? { gorunen: OZET_SATIRI } : {})} />
            {(d.durum === 'islenemedi' || d.satirlar.some((x) => !x.uygulanir)) && (
              <p className="tc-vr-ipucu">{nedenMetni(d)}</p>
            )}
            <p className="tc-vr-ipucu">{d.yazan ?? 'Silinmiş kişi'}, {anYaz(d.yazildi)}</p>
          </li>
        ))}
      </ul>
    );
  return (
    <section className="tc-vr-panel" aria-label="Bekleyen değişiklikler">
      {ozet && kayitlar.length > 1 ? (
        <>
          <AcilirBolum baslik={`Bekleyen değişiklikler${ilk ? `, ilki ${gunYaz(ilk.ilkGun)}` : ''}`} sayi={kayitlar.length}>{govde}</AcilirBolum>
          {uygulanamayan > 0 && <p className="tc-vr-alan-hata"><Simge ad="alert" boyut="k" />{uygulanamayan.toLocaleString('tr-TR')} değişiklik uygulanamadı; ayrıntısı listede.</p>}
        </>
      ) : <><h3>Bekleyen değişiklikler</h3>{govde}</>}
      <OnayPenceresi acik={secili !== null} baslik="Bekleyen değişikliği iptal et" onayMetni="İptal et" tehlikeli yukleniyor={iptal.isPending}
        onayla={() => { if (secili) iptal.mutate(secili); }} vazgec={() => seciliYaz(null)}>
        {secili && <p>{gunYaz(secili.ilkGun)} gününden itibaren geçerli olacak {secili.satirlar.length.toLocaleString('tr-TR')} kaydın değişikliği silinir. Bugünkü düzen aynı kalır.</p>}
      </OnayPenceresi>
    </section>
  );
}

export function IleriDegisiklik({ bugunku, acik, degistir, icerik }: { bugunku: TakvimCevabi; acik: DuzenTaslagi; degistir: TaslakDegistir; icerik: Icerik }) {
  const { bugun } = bugunku;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { komutlar, ilkGun } = acik;
  const [onayda, onaydaYaz] = useState(false);
  const hata = ileriHatasi(ilkGun, bugun);
  const { gunu, taslak, satirlar, y, metinler } = useGunTaslagi({ acik, degistir, gecerliGun: hata === null, mesgul: false });
  const { yerine, sonraki } = bekleyenleriBul(useIleriListesi().data, satirlar, ilkGun);
  const kaydet = useMutation({
    mutationFn: () => tekrarKorumaliGonder((d) => api.post<IleriListesi>(YOL, { ilkGun, satirlar }, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSuccess: async () => {
      onaydaYaz(false); degistir(() => ({ komutlar: [] }));
      bildir('tamam', `Kaydedildi. Değişiklik ${gunYaz(ilkGun)} günü başlar.`);
      await istemci.invalidateQueries({ queryKey: ['vardiya'] });
    },
    onError: (e) => bildir('hata', hataIletisi(e, 'Kaydedilemedi.')),
  });
  const sayi = satirlar.length.toLocaleString('tr-TR');
  const kaydedilir = satirlar.length > 0 && hata === null;
  return (
    <>
      <section className="tc-vr-panel tc-vr-ileri-kipi" aria-label="Değişikliğin başlayacağı gün">
        <h3>Değişiklik hangi gün başlayacak?</h3>
        <div className="tc-vr-satir">
          <label className="tc-vr-etiket">İlk gün
            <TarihGirdisi deger={ilkGun} degistir={(g) => degistir(() => ({ ilkGun: g }))} />
          </label>
        </div>
        {hata && <p className="tc-vr-alan-hata" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
        <p className="tc-vr-ipucu">
          {hata === null ? `Aşağıda ${gunYaz(ilkGun)} gününün düzeni görünür, bekleyen değişiklikler içindedir. ` : ''}Değiştirip kaydet; bugünkü düzen o güne kadar aynı kalır. Yeni vardiya "Bugünden" seçiliyken eklenir.
        </p>
        {komutlar.length > 0 && <div><Dugme simge="x" onClick={() => degistir(() => ({ komutlar: [] }))}>Değişiklikleri sil</Dugme></div>}
      </section>
      {hata !== null ? null : gunu.isPending ? <DurumKutusu durum="yukleniyor" /> : gunu.isError ? <DurumKutusu durum="hata" yenile={() => { void gunu.refetch(); }} />
        : taslak && icerik(taslak, y)}
      <div className="tc-vr-kaydet" data-degisti={kaydedilir ? '' : undefined}><SabitEylem etkin={kaydedilir}>
        <Dugme tur="birincil" boyut="ana" disabled={!kaydedilir} onClick={() => onaydaYaz(true)}>
          {hata !== null && komutlar.length > 0 ? 'Önce ilk günü düzelt' : satirlar.length === 0 ? 'Değişiklik yok' : `Değişikliği kaydet (${sayi})`}
        </Dugme>
      </SabitEylem></div>
      <BekleyenDegisiklikler vardiyalar={bugunku.vardiyalar} />
      <Pencere acik={onayda} kapat={() => { if (!kaydet.isPending) onaydaYaz(false); }} baslik="Düzen ileri tarihte değişecek" alt={(
        <>
          <Dugme onClick={() => onaydaYaz(false)} disabled={kaydet.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate()}>Kaydet</Dugme>
        </>
      )}>
        <div className="tc-vr-form">
          <p><strong>{gunYaz(ilkGun)}</strong> gününden itibaren {sayi} kayıt değişecek:</p>
          <SatirListesi metinler={metinler} />
          <strong>Bilmen gerekenler</strong>
          <ul className="tc-vr-degisenler">
            <li>Bugünkü düzen o güne kadar değişmez. İlk gün gelene kadar iptal edebilirsin.</li>
            {yerine > 0 && <li>Aynı günden bekleyen {yerine.toLocaleString('tr-TR')} kaydın yerine geçer.</li>}
            {sonraki.length > 0 && <li>Aynı kaydın daha sonraki değişikliği var ({gunleriYaz(sonraki)}); o günden itibaren onun değeri geçerli olur.</li>}
            <li>Bu günlerde işi olan canlı plan "vardiya düzeni değişti" diye uyarır; planı yeniden kur.</li>
            <li>Girilmiş fazla mesai ve izinler değişmez.</li>
          </ul>
        </div>
      </Pencere>
    </>
  );
}
