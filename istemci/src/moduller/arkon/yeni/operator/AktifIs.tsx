import type { ReactNode } from 'react';
import { BilgiListesi, DurumKutusu, Ilerleme, Simge, type BilgiSatiri } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tarihMetni, zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { adimTuru } from '../../../../../../arkon/web/src/data/adim-turu.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { durumMetni, useIsMalzemeDurumu } from '../../baglanti.ts';
import { hazirlikMetni } from './kurallar.ts';
import type { IsYeriBilgisi } from './Parcalar.tsx';
import type { IlkParcaDurumu, Is } from './tipler.ts';

// 4240 D2: İş ayrıntısı penceresinin Aktif iş sekmesi. Ekrandaki işin terminalde zaten bilinen alanları tek salt okunur formda;
// yazma yoktur, sayım ve durum bugünkü yerinde kalır. Terminalin bilmediği alan (önceki adımdan gelecek, son 10 çevrim) uydurulmaz.
export interface AktifIsBilgisi {
  is: Is;
  // Durum ve geçen süresi (terminalin AnlikDurum'u); büyük durum şeridiyle aynı kaynak.
  durum: ReactNode;
  // Emrin rotasında bu adımın sırası; rota okunmamışsa null.
  adim: { sira: number; toplam: number } | null;
  // Sınır dışı ölçüm yüzünden kalite kararına ayrılmış parça; rota okunmamışsa verilmez.
  ayrilan?: number | undefined;
  yer: IsYeriBilgisi;
  operator: string | null;
  // Terminalin TMI hatalı sayısı; TMI dışı işte undefined (hurda gösterilir), okunamadıysa null.
  hatali: number | null | undefined;
  // Ne iyi ne hatalı yazılmış adet ile işin baştaki adedi; hedefsiz işte null.
  kalan: number | null;
  toplam: number | null;
  // Bu tablette ölçülen son çevrim (ms); sayım olmadıysa null ya da 0.
  sonCevrim: number | null;
  ilk: IlkParcaDurumu;
  // Şimdiki durumun başladığı an (terminalin `since`'i); işin ilk başlama anı terminalde kalıcı değildir, gösterilmez.
  since: number | null;
  simdi: number;
}

const sayi = (n: number): string => n.toLocaleString('tr-TR');
const sn = (s: number): string => (s >= 120 ? `${sayi(Math.round(s / 60))} dk` : `${sayi(Math.round(s))} sn`);
const an = (ms: number): string => zamanMetni(new Date(ms).toISOString());
const mono = (x: string): ReactNode => <span className="tc-ay1-mono">{x}</span>;

function ilkParcaMetni(ilk: IlkParcaDurumu): ReactNode {
  if (ilk.kararBekleyen) return <span className="tc-ay1-ai-uyari">Karar bekliyor · {sayi(ilk.kararBekleyen)} adet</span>;
  if (ilk.acik) return <span className="tc-ay1-ai-uyari">{ilk.yeniden ? 'Yeniden açık' : 'Açık'} · {sayi(Math.max(0, ilk.sayilan))} sayıldı</span>;
  if (ilk.tmi) return 'TMI kararı bekleniyor';
  return 'Açık değil';
}

function Bolum({ ad, simge, satirlar }: { ad: string; simge: SimgeAdi; satirlar: readonly BilgiSatiri[] }) {
  return (
    <section className="tc-ay1-ai-bolum" aria-label={ad}>
      <h3><Simge ad={simge} boyut="k" />{ad}</h3>
      <BilgiListesi satirlar={satirlar} />
    </section>
  );
}

export function AktifIs({ bilgi }: { bilgi: AktifIsBilgisi }) {
  const { is, durum, adim, yer, operator, hatali, kalan, toplam, sonCevrim, ilk, since, simdi } = bilgi;
  const pkg = is.pkg;
  const emirId = is.empty ? null : tmiEmirId(pkg);
  const { durum: malzeme } = useIsMalzemeDurumu(yer.istasyon, emirId);
  if (is.empty) return <DurumKutusu durum="bos" mesaj="Ekranda iş yok" />;

  const hataliAdet = hatali === undefined ? is.scrap : hatali;
  const tur = adimTuru(pkg);
  const plan = pkg?.tmi?.plan;
  const opNo = pkg?.tmi?.opNo;
  const cevrim = is.cycle > 0 ? is.cycle : null;
  // Tahmin yalnız çalışan işte ve plan çevrimiyle; adı bunu söyler (Kokpit'in plan bitişi değildir).
  const tahmin = is.state === 'running' && cevrim !== null && kalan !== null && kalan > 0 ? an(simdi + kalan * cevrim * 1000) : null;
  const malzemeMetni = malzeme && malzeme.girdi > 0 ? durumMetni(malzeme) : null;

  const kimlik: BilgiSatiri[] = [
    ['Üretim emri', mono(is.no)],
    ['İş emri', opNo !== undefined ? mono([`Op ${String(opNo)}`, adim ? `Adım ${String(adim.sira)}/${String(adim.toplam)}` : null].filter(Boolean).join(' · ')) : null],
    ['Parça', is.part || null],
    ['Malzeme kodu', pkg?.partNo ? mono(pkg.partNo) : null],
    ['Revizyon', pkg?.rev || null],
    ['Proje', pkg?.proje || null],
    ['Adım türü', tur ? [tur.etiket, tur.aciklama].filter(Boolean).join(' · ') : 'Rota adımı'],
    ['Öncelik', is.urgent ? <span className="tc-ay1-ai-hata">Acil</span> : 'Normal'],
  ];
  const miktar: BilgiSatiri[] = [
    ['İyi', mono(sayi(is.good))],
    [hatali === undefined ? 'Hurda' : 'Hatalı', hataliAdet === null ? null : hataliAdet > 0 ? <span className="tc-ay1-ai-hata tc-ay1-mono">{sayi(hataliAdet)}</span> : mono('0')],
    ['Kalan', kalan === null ? null : mono(sayi(kalan))],
    ['Toplam', toplam === null || toplam === 0 ? null : mono(`${sayi(toplam)} adet`)],
  ];
  // Rotada girdi yoksa malzeme satırı hiç çıkmaz (bugünkü malzeme çipi gibi); boş tire anlamsız.
  if (malzemeMetni) miktar.push(['Malzeme', <span data-ton={malzemeMetni.ton} className="tc-ay1-ai-ton">{malzemeMetni.metin}</span>]);
  const sure: BilgiSatiri[] = [
    ['Çevrim (plan)', cevrim === null ? null : mono(sn(cevrim))],
    ['Son çevrim', sonCevrim ? mono(sn(sonCevrim / 1000)) : null],
    ['Ayar süresi', pkg?.setup ? mono(`${sayi(pkg.setup)} dk`) : null],
    ['Bu duruma geçti', since === null ? null : mono(an(since))],
    ['Plana göre bitiş', tahmin ? <span title="Kalan adet × plan çevrimi; Kokpit planı değildir">{mono(tahmin)}</span> : null],
    ['Termin', is.due ? mono(tarihMetni(is.due)) : null],
  ];
  const yerKisi: BilgiSatiri[] = [
    ['İstasyon', yer.istasyon ? mono(yer.istasyon) : null],
    ['Makine', yer.makine ? <span title={yer.makineAd ?? undefined}>{mono(yer.makine)}{yer.makineAd ? ` · ${yer.makineAd}` : ''}</span> : <span className="tc-ay1-ai-uyari">Seçilmedi</span>],
    ['Operatör', operator || null],
    ['Malzeme kartı', typeof is.kart === 'number' ? mono(`#${String(is.kart)}`) : null],
    ['Plan sırası', plan?.sira ? [`${String(plan.sira)}. sıra`, plan.kaynak?.ad].filter(Boolean).join(' · ') : null],
  ];
  const ayrilan = bilgi.ayrilan ?? 0;
  const acikNot = (is.pins ?? []).filter((p) => p.status === 'open').length;
  const kalite: BilgiSatiri[] = [
    ['Hazırlık', hazirlikMetni(is) === null ? null : mono(hazirlikMetni(is)!)],
    ['İlk parça', ilkParcaMetni(ilk)],
    ...(ayrilan > 0 ? [['Ayrılan parça', <span className="tc-ay1-ai-uyari">{sayi(ayrilan)} adet · kalite ölçecek</span>] as const] : []),
    ['Son kalite kararı', is.lastDecision ? `${is.lastDecision.status} · ${an(is.lastDecision.at)}` : null],
    ['Açık not', acikNot ? `${sayi(acikNot)} not` : 'Yok'],
  ];

  return (
    <div className="tc-ay1-ai">
      <header className="tc-ay1-ai-bas">
        <div className="tc-ay1-ai-kimlik">
          <div className="tc-ay1-ai-durum">{durum}<span className="tc-ay1-etiket tc-ay1-tcark-ekranda">Ekranda</span></div>
          <h3 className="tc-ay1-ai-baslik">{is.op || is.no}</h3>
          <p className="tc-ay1-ai-alt tc-ay1-mono">{[is.part, pkg?.partNo, pkg?.rev ? `Rev\u00a0${pkg.rev}` : null, `Emir\u00a0${is.no}`].filter(Boolean).join(' ·\u00a0')}</p>
        </div>
        <div className="tc-ay1-ai-sayac">
          <span className="tc-ay1-ust-yazi">İyi / toplam</span>
          <b className="tc-ay1-mono">{sayi(is.good)} <small>/ {toplam ? sayi(toplam) : '—'}</small></b>
          <Ilerleme deger={toplam ? is.good : null} en={toplam ?? 1} etiket={`${is.no} ilerlemesi`} ince />
          <small>{kalan === null || !toplam ? '—' : `%${String(Math.floor((is.good / toplam) * 100))} · ${sayi(kalan)} kaldı`}</small>
        </div>
      </header>
      <div className="tc-ay1-ai-izgara">
        <Bolum ad="Kimlik" simge="file" satirlar={kimlik} />
        <Bolum ad="Miktar" simge="layers" satirlar={miktar} />
        <Bolum ad="Süre ve zaman" simge="clock" satirlar={sure} />
        <Bolum ad="Yer ve kişi" simge="pin" satirlar={yerKisi} />
        <Bolum ad="Hazırlık ve kalite" simge="clipboard-check" satirlar={kalite} />
        <section className="tc-ay1-ai-bolum" aria-label="Not">
          <h3><Simge ad="edit" boyut="k" />Not</h3>
          {pkg?.note?.trim() ? <p className="tc-ay1-ai-not">{pkg.note.trim()}</p> : <p className="tc-ay1-soluk">Hazırlık notu yok</p>}
        </section>
      </div>
    </div>
  );
}
