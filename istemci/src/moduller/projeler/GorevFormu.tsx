// Yeni görev, görevi düzenleme ve APQP'den görev verme. Kontrol akışının kararını (kim bitirir, kim onaylar) sunucu verir.
import { useState } from 'react';
import type { Gorev, GorevDurumu, GorevEkleGovdesi, GorevGuncelleGovdesi, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { CokSatir, FormBolmesi, FormKarti, FormPenceresi, Girdi, IsaretKutusu, Secim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { useFormKimligi } from '../../ortak/veri/form-kimligi.ts';
import { AtamaSecimi, YAPAN_IPUCU, atamaCoz, atamaDegeri, useAtamaSecenekleri } from './Atama.tsx';
import { FAZ_ADLARI } from './apqp-gorunum.ts';
import { GOREV_DURUMLARI, GOREV_DURUM_METNI, atamaMetni, tarihMetni } from './gosterim.ts';
import { bosIseNull, sayiYaDaNull, useYonetimKomutu } from './komut.ts';
import { TarihAraligi } from './TarihAraligi.tsx';
import { aralikGunu } from './tarih-araligi.ts';

// "Kontrolde" yalnız akışla gelinir (yapan "Bitti" der); düzenlemede seçenek olarak yalnız görev zaten kontroldeyse durur.
const KONTROLDE_IPUCU = 'Kontrol bekliyor: önce onaylanmalı ya da geri gönderilmeli.';
const durumSecenekleri = (mevcut: GorevDurumu) => GOREV_DURUMLARI
  .filter((d) => d !== 'kontrolde' || mevcut === 'kontrolde')
  .map((d) => ({ deger: d, baslik: GOREV_DURUM_METNI[d] }));

// 4022: aşama APQP fazından seçilir ("Faz N · ad"; APQP şablonu ve Gantt aynı biçimi okur). Faza uymayan aşama "Başka aşama"da yazılır.
const BASKA_ASAMA = '__baska';
const FAZ_SECENEKLERI = [
  ...FAZ_ADLARI.map((ad, i) => { const deger = `Faz ${String(i + 1)} · ${ad}`; return { deger, baslik: deger }; }),
  { deger: BASKA_ASAMA, baslik: 'Başka aşama (yazarak)' },
];
const asamaKipi = (asama: string): string =>
  asama === '' ? '' : FAZ_SECENEKLERI.some((s) => s.deger === asama && s.deger !== BASKA_ASAMA) ? asama : BASKA_ASAMA;

// 4205 D3: APQP satırından verilen yeni görev. Ad, faz ve hedef satırdan önerilir; kanıt zorunlu açık gelir; satır bağı sonradan değişmez.
// 4314: teslimat null ise görev yalnız faza verilir (teslimatı olmayan Planlama fazı gibi): aşama fazdır, satıra bağlanmaz, kanıt zorunlu gelmez.
export interface ApqpSatirOnerisi { teslimat: string | null; ad: string; faz: number; hedef: string }

interface GorevFormuOzellikleri {
  projeId: number; yonetim: ProjeYonetimiCevabi; gorev: Gorev | null; kapat: () => void; apqp?: ApqpSatirOnerisi | null;
}

export function GorevFormu({ gorev, ...z }: GorevFormuOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(gorev);
  return <GorevAlanlari key={anahtar} gorev={kayit} yenile={yenile} {...z} />;
}

interface Taslak {
  ad: string; tasId: string; yapan: string; kontrol: string; yedek: string; fazKipi: string; asama: string; planBaslangic: string; planBitis: string;
  oncekiId: string; aciklama: string; gercekBaslangic: string; gercekBitis: string; ilerleme: string; durum: GorevDurumu; kanitZorunlu: boolean;
}
const fazAsamasi = (satir: ApqpSatirOnerisi): string => `Faz ${String(satir.faz)} · ${FAZ_ADLARI[satir.faz - 1] ?? ''}`;

function taslakOf(gorev: Gorev | null, satir: ApqpSatirOnerisi | null): Taslak {
  if (gorev === null) {
    const asama = satir === null ? '' : fazAsamasi(satir);
    return {
      ad: satir?.ad ?? '', tasId: '', yapan: '', kontrol: '', yedek: '', fazKipi: asamaKipi(asama), asama, planBaslangic: '', planBitis: satir?.hedef ?? '',
      oncekiId: '', aciklama: '', gercekBaslangic: '', gercekBitis: '', ilerleme: '0', durum: 'yapilacak', kanitZorunlu: satir !== null && satir.teslimat !== null,
    };
  }
  return {
    ad: gorev.ad, tasId: gorev.kilometreTasiId === null ? '' : String(gorev.kilometreTasiId),
    yapan: atamaDegeri({ kisiId: gorev.sorumluKisiId, rolId: gorev.yapanRolId }),
    kontrol: atamaDegeri({ kisiId: gorev.kontrolKisiId, rolId: gorev.kontrolRolId }),
    yedek: atamaDegeri({ kisiId: gorev.yedekKontrolKisiId, rolId: gorev.yedekKontrolRolId }),
    fazKipi: asamaKipi(gorev.asama ?? ''), asama: gorev.asama ?? '', planBaslangic: gorev.planBaslangic, planBitis: gorev.planBitis,
    oncekiId: gorev.oncekiGorevId === null ? '' : String(gorev.oncekiGorevId), aciklama: gorev.aciklama ?? '',
    gercekBaslangic: gorev.gercekBaslangic ?? '', gercekBitis: gorev.gercekBitis ?? '', ilerleme: String(gorev.ilerleme), durum: gorev.durum, kanitZorunlu: gorev.kanitZorunlu,
  };
}

function gorevHatalari(t: Taslak, gorev: Gorev | null): Record<string, string> {
  const h: Record<string, string> = {};
  if (t.ad.trim() === '') h.ad = 'Görev adı zorunlu.';
  if (t.planBaslangic === '') h.planBaslangic = 'Plan başlangıcını seçin.';
  if (t.planBitis === '') h.planBitis = 'Plan bitişini seçin.';
  else if (t.planBaslangic !== '' && t.planBitis < t.planBaslangic) h.planBitis = 'Plan bitişi başlangıçtan önce olamaz.';
  if (t.fazKipi === BASKA_ASAMA && t.asama.trim() === '') h.asama = 'Aşama adını yazın.';
  if (gorev === null) return h;
  const bitti = t.durum === 'bitti';
  if ((bitti || t.gercekBitis !== '') && t.gercekBaslangic === '') h.gercekBaslangic = bitti ? 'Biten görevin gerçek başlangıç tarihi zorunlu.' : 'Gerçek bitiş için gerçek başlangıç da gerekli.';
  else if (t.gercekBitis !== '' && t.gercekBitis < t.gercekBaslangic) h.gercekBitis = 'Gerçek bitiş başlangıçtan önce olamaz.';
  if (bitti && t.gercekBitis === '') h.gercekBitis = 'Biten görevin gerçek bitiş tarihi zorunlu.';
  // Boş kutu sıfır sayılıp eski ilerlemeyi silerdi.
  if (!bitti && gorev.adimToplam === 0 && !(/^\d{1,3}$/.test(t.ilerleme.trim()) && Number(t.ilerleme) <= 100)) h.ilerleme = '0 ile 100 arasında tam sayı yazın.';
  return h;
}

// Sunucunun alan adı ile kutunun adı ayrı olanlar.
const ALAN_ESI: Readonly<Record<string, keyof Taslak>> = {
  sorumluKisiId: 'yapan', yapanRolId: 'yapan', kontrolKisiId: 'kontrol', kontrolRolId: 'kontrol', yedekKontrolKisiId: 'yedek', yedekKontrolRolId: 'yedek',
  kilometreTasiId: 'tasId', oncekiGorevId: 'oncekiId',
};
// Yedek kutusu yalnız kontrol eden seçiliyken çizilir; hatası görünen kutuya yazılır.
const alanEsle = (alan: string, t: Taslak): string => { const yol = ALAN_ESI[alan] ?? alan; return yol === 'yedek' && t.kontrol === '' ? 'kontrol' : yol; };

function planGovdesi(t: Taslak) {
  const y = atamaCoz(t.yapan), k = atamaCoz(t.kontrol), yd = atamaCoz(t.kontrol === '' ? '' : t.yedek);
  return {
    kilometreTasiId: sayiYaDaNull(t.tasId), ad: t.ad, aciklama: bosIseNull(t.aciklama), sorumluKisiId: y.kisiId, planBaslangic: t.planBaslangic, planBitis: t.planBitis,
    oncekiGorevId: sayiYaDaNull(t.oncekiId), asama: bosIseNull(t.asama), yapanRolId: y.rolId, kontrolKisiId: k.kisiId, kontrolRolId: k.rolId,
    yedekKontrolKisiId: yd.kisiId, yedekKontrolRolId: yd.rolId, kanitZorunlu: t.kanitZorunlu,
  };
}

const baslikOf = (gorev: Gorev | null, satir: ApqpSatirOnerisi | null): string => (gorev !== null ? `Görev: ${gorev.ad}`
  : satir === null ? 'Yeni görev' : satir.teslimat === null ? `Faza görev ver: ${fazAsamasi(satir)}` : `Görev ver: ${satir.ad}`);

function GorevAlanlari({ projeId, yonetim, gorev, kapat, apqp = null, yenile }: GorevFormuOzellikleri & { yenile: (() => void) | undefined }) {
  const satir = gorev === null ? apqp : null;
  const [acilis] = useState(() => taslakOf(gorev, satir));
  const [digerAcik, digerAcikYaz] = useState(false);
  // Sunucu da reddeder (409): kontrolde bekleyen görevin kontrol edeni iş bittikten sonra seçilmez.
  const kontrolKilitli = gorev?.durum === 'kontrolde';
  // Adımı olan görevin ilerlemesini sunucu adımlardan hesaplar, buradan yazılanı almaz.
  const adimli = gorev !== null && gorev.adimToplam > 0;
  const atamalar = useAtamaSecenekleri();
  const tasSecenekleri = yonetim.kilometreTaslari.filter((x) => x.etkin || x.id === gorev?.kilometreTasiId).map((x) => ({ deger: String(x.id), baslik: x.ad }));
  const oncekiSecenekleri = yonetim.gorevler.filter((g) => g.id !== gorev?.id).map((g) => ({ deger: String(g.id), baslik: g.ad }));
  const komut = useYonetimKomutu<{ govde: GorevEkleGovdesi; istekKimligi: string } | { govde: GorevGuncelleGovdesi; id: number }>(
    projeId,
    (y) => ('id' in y ? api.post(`/projeler/gorevler/${String(y.id)}/guncelle`, y.govde) : api.post(`/projeler/${String(projeId)}/gorevler`, y.govde, { istekKimligi: y.istekKimligi })),
    kapat,
  );
  const kimlikle = useFormKimligi({ yalin: 'görev', belirtili: 'görevi' });
  const form = useForm<Taslak>({
    ilk: acilis, hataIletisi: 'Görev kaydedilemedi', alanEsle, dogrula: (t) => gorevHatalari(t, gorev),
    kaydet: (t) => {
      const plan = planGovdesi(t);
      if (gorev === null) {
        const govde: GorevEkleGovdesi = { ...plan, ...(satir === null || satir.teslimat === null ? {} : { apqpTeslimat: satir.teslimat }) };
        return kimlikle((istekKimligi) => komut.mutateAsync({ govde, istekKimligi }));
      }
      return komut.mutateAsync({ id: gorev.id, govde: {
        ...plan, gercekBaslangic: bosIseNull(t.gercekBaslangic), gercekBitis: bosIseNull(t.gercekBitis),
        ilerleme: t.durum === 'bitti' ? 100 : adimli ? gorev.ilerleme : Number(t.ilerleme), durum: t.durum, surum: gorev.surum,
      } });
    },
  });
  const t = form.degerler, bitti = t.durum === 'bitti';

  const eskiAd = (deger: string, ilk: string, kisi: string | null | undefined, rol: string | null | undefined): string | null => (deger === '' ? null
    : atamalar.secenekler.find((s) => s.deger === deger)?.baslik.replace(/^(Kişi|Rol): /, '') ?? (deger === ilk ? atamaMetni(kisi ?? null, rol ?? null) : null));
  const h = gorevHatalari(t, gorev), gun = aralikGunu({ baslangic: t.planBaslangic, bitis: t.planBitis });
  const tarihSatiri = (ad: string, alan: 'planBaslangic' | 'planBitis'): FormOzetSatiri => ({ ad, git: alan, zorunlu: true, deger: h[alan] === undefined ? tarihMetni(t[alan]) : null });
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Görev adı', git: 'ad', zorunlu: true, deger: h.ad === undefined ? 'yazıldı' : null },
    { ad: 'Yapan', git: 'yapan', deger: eskiAd(t.yapan, acilis.yapan, gorev?.sorumluAd, gorev?.yapanRolAd) },
    { ad: 'Kontrol eden', git: 'kontrol', deger: eskiAd(t.kontrol, acilis.kontrol, gorev?.kontrolKisiAd, gorev?.kontrolRolAd) },
    tarihSatiri('Plan başlangıç', 'planBaslangic'), tarihSatiri('Plan bitiş', 'planBitis'),
    ...(gorev === null ? [] : [
      { ad: 'Durum', git: 'durum', deger: GOREV_DURUM_METNI[t.durum] },
      ...(['gercekBaslangic', 'gercekBitis', 'ilerleme'] as const).filter((a) => h[a] !== undefined)
        .map((a) => ({ ad: { gercekBaslangic: 'Gerçek başlangıç', gercekBitis: 'Gerçek bitiş', ilerleme: 'İlerleme' }[a], git: a, zorunlu: true, deger: null })),
    ]),
    ...(h.asama === undefined ? [] : [{ ad: 'Aşama adı', git: 'asama', zorunlu: true, deger: null }]),
  ];
  const digerleri = [
    tasSecenekleri.find((s) => s.deger === t.tasId)?.baslik, t.asama.trim(), t.oncekiId === '' ? '' : `önce: ${oncekiSecenekleri.find((s) => s.deger === t.oncekiId)?.baslik ?? ''}`,
    t.kanitZorunlu ? 'kanıt zorunlu' : '', t.aciklama.trim() === '' ? '' : 'açıklama var',
  ].filter((x) => x !== undefined && x !== '');

  return (
    <FormPenceresi
      acik kapat={kapat} baslik={baslikOf(gorev, satir)} form={form} kirli={JSON.stringify(t) !== JSON.stringify(acilis)} {...(yenile === undefined ? {} : { yenile })}
      ozetli={{ simge: 'check', yanda: true, sonuc: gun === null ? (t.planBaslangic !== '' && t.planBitis !== '' ? 'Tarihler ters' : 'Tarih seçilmedi') : `Plan ${String(gun)} gün`, satirlar }}
    >
      <FormKarti simge="users" baslik="Görev">
        <div className="tc-ozf-alanlar">
          <div data-tam="" data-git="ad"><Girdi etiket="Görev adı" required maxLength={200} autoComplete="off" {...form.alan('ad')} /></div>
          <div data-git="yapan">
            <AtamaSecimi
              etiket="Yapan" deger={t.yapan} ad={gorev === null ? null : atamaMetni(gorev.sorumluAd, gorev.yapanRolAd)} secenekler={atamalar.secenekler}
              hata={form.hata('yapan') ?? atamalar.hata} bos="Atanmadı" ipucu={YAPAN_IPUCU} degistir={(yapan) => { form.degistir({ yapan }); }}
            />
          </div>
          <div data-git="kontrol">
            <AtamaSecimi
              etiket="Kontrol eden" deger={t.kontrol} ad={gorev === null ? null : atamaMetni(gorev.kontrolKisiAd, gorev.kontrolRolAd)}
              secenekler={atamalar.secenekler} hata={form.hata('kontrol') ?? atamalar.hata} bos="Yok" kilitli={kontrolKilitli}
              ipucu={kontrolKilitli ? KONTROLDE_IPUCU : 'Seçilirse görev onayla biter; yapan kendi işini onaylayamaz.'} degistir={(kontrol) => { form.degistir({ kontrol }); }}
            />
          </div>
          {t.kontrol !== '' && (
            <div data-tam="" data-git="yedek">
              <AtamaSecimi
                etiket="Yedek kontrol eden" deger={t.yedek} ad={gorev === null ? null : atamaMetni(gorev.yedekKontrolKisiAd, gorev.yedekKontrolRolAd)}
                secenekler={atamalar.secenekler} hata={form.hata('yedek') ?? atamalar.hata} bos="Yok" kilitli={kontrolKilitli}
                ipucu={kontrolKilitli ? KONTROLDE_IPUCU : 'Kontrol 2 gün bekler ya da kontrol eden işi yapan kişiyse yedek onaylar.'} degistir={(yedek) => { form.degistir({ yedek }); }}
              />
            </div>
          )}
        </div>
      </FormKarti>
      <FormKarti simge="calendar" baslik={gorev === null ? 'Tarihler' : 'Tarihler ve durum'}>
        <div className="tc-prj-gorev-tarihleri">
          <div className="tc-ozf-alanlar">
            <div data-yarim="" data-git="planBaslangic"><Girdi etiket="Plan başlangıç" type="date" required {...form.alan('planBaslangic')} /></div>
            <div data-yarim="" data-git="planBitis"><Girdi etiket="Plan bitiş" type="date" required {...form.alan('planBitis')} /></div>
          </div>
          <TarihAraligi
            etiket="Plan tarihleri" aralik={{ baslangic: t.planBaslangic, bitis: t.planBitis }}
            degistir={(a) => { form.degistir({ planBaslangic: a.baslangic, planBitis: a.bitis }); }}
          />
          {gorev !== null && (
            <div className="tc-ozf-alanlar">
              <div data-yarim="" data-git="durum">
                <Secim
                  etiket="Durum" required value={t.durum} secenekler={durumSecenekleri(gorev.durum)} hata={form.hata('durum')}
                  ipucu={t.kontrol !== '' ? 'Kontrol edeni olan görev düzenlemeyle bitmez; yapan "Bitti" der, kontrol eden onaylar.' : undefined}
                  onChange={(e) => { form.degistir({ durum: e.target.value as GorevDurumu }); }}
                />
              </div>
              <div data-yarim="" data-git="ilerleme">
                <Girdi
                  etiket="İlerleme (%)" inputMode="numeric" autoComplete="off" {...form.alan('ilerleme')} value={bitti ? '100' : t.ilerleme}
                  disabled={bitti || adimli} ipucu={bitti ? 'Biten görev %100 sayılır.' : adimli ? 'Görevin adımlarından hesaplanır.' : undefined}
                />
              </div>
              <div data-yarim="" data-git="gercekBaslangic"><Girdi etiket="Gerçek başlangıç" type="date" {...form.alan('gercekBaslangic')} /></div>
              <div data-yarim="" data-git="gercekBitis"><Girdi etiket="Gerçek bitiş" type="date" ipucu={bitti ? 'Biten görevde zorunlu.' : undefined} {...form.alan('gercekBitis')} /></div>
            </div>
          )}
        </div>
      </FormKarti>
      <FormBolmesi
        baslik="Diğer" ozet={digerleri.length > 0 ? digerleri.join(' · ') : 'kilometre taşı, faz, önceki görev, kanıt, açıklama'} dolu={digerleri.length > 0} acik={digerAcik} acikYaz={digerAcikYaz}
      >
        <div className="tc-ozf-alanlar">
          <div><Secim etiket="Kilometre taşı" bosSecenek="Bağlı değil" secenekler={tasSecenekleri} {...form.alan('tasId')} /></div>
          <div><Secim etiket="Önceki görev" bosSecenek="Yok" secenekler={oncekiSecenekleri} ipucu="Bu görev hangi görevin ardından başlar." {...form.alan('oncekiId')} /></div>
          <div>
            <Secim
              etiket="Faz" value={t.fazKipi} bosSecenek="Fazsız" secenekler={FAZ_SECENEKLERI} ipucu="APQP fazı seçilen görev APQP Gantt'ta o fazın altında görünür."
              hata={t.fazKipi === BASKA_ASAMA ? undefined : form.hata('asama')}
              onChange={(e) => { form.degistir({ fazKipi: e.target.value, asama: e.target.value === BASKA_ASAMA ? '' : e.target.value }); }}
            />
          </div>
          {t.fazKipi === BASKA_ASAMA && <div data-git="asama"><Girdi etiket="Aşama adı" maxLength={80} ipucu="Görevler listede aşamaya göre okunur." {...form.alan('asama')} /></div>}
          <div data-tam=""><IsaretKutusu etiket="Bitirmek için kanıt zorunlu" checked={t.kanitZorunlu} onChange={(e) => { form.degistir({ kanitZorunlu: e.target.checked }); }} /></div>
          <div data-tam=""><CokSatir etiket="Açıklama" rows={2} maxLength={1000} {...form.alan('aciklama')} /></div>
        </div>
      </FormBolmesi>
    </FormPenceresi>
  );
}
