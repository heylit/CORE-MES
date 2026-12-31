// Lot takibinin kaç kez koptuğu (5522): gece sayılır. Yalnız sayı ve iş numarası gösterir; her sayı hata değildir, düzeltme düğmesi yoktur.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { LotSayaci, LotSayaclari, LotsuzHareketNedeni, UrunHesabiEngeli } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { zamanMetni } from './gorunum.ts';
import './stok.css';

const NEDENLER: Readonly<Record<LotsuzHareketNedeni, string>> = {
  hammadde: 'Hammadde depodan lotsuz verilmiş', islenmis: 'İşlenmiş parça lotsuz taşınmış', 'kartsiz-sayim': 'Sayım lotsuz yazılmış', eksiden: 'Yetmeyen parça eksiye yazılmış', elle: 'Elle verilmiş', oteki: 'Başka',
};
const YAZILAMAMA: Readonly<Record<string, string>> = {
  'kisi-eslenmedi': 'Kişi eşlenmemiş', 'fire-eslenmedi': 'Fire adı eşlenmemiş', 'adim-calismiyor': 'Operasyon çalışmıyor', 'emir-kapali': 'İş kapalı', 'is-emri-yok': 'İş emri yok', 'kaynak-degisti': 'Kayıt SmartES’te değişmiş', 'eksi-fire': 'Fire eksiye düşmüş',
};
const ENGELLER: Readonly<Record<UrunHesabiEngeli, string>> = {
  malzemesiz: 'Emrin ürün kartı yok', 'alt-parca': 'Alt parçalı iş', carpanli: 'Bir mamulde birden çok parçası olan kol', 'sinirli-sayim': 'Sayımın bir bölümü stoğa yazılmamış', 'fason-red': 'Fasondan reddedilmiş parça dönmüş',
  'adim-yok': 'Sayılan operasyon rotada bulunamadı', 'son-adim-belirsiz': 'Birden çok son operasyonu var', stoklanmaz: 'Ürünü stokta tutulmuyor',
};
const n = (sayi: number): string => sayi.toLocaleString('tr-TR');
type Parca = readonly [ad: string, sayi: number | string];
// toplamsiz: parçaların ilki toplam değildir. Toplamı sıfır olan satırda kırılım yazılmaz.
export interface Satir { ad: string; not?: string; sayac: LotSayaci | null; parcalar: readonly Parca[]; toplamsiz?: true; ek?: ReactNode }

export function SayacSatiri({ satir: { ad, not, sayac, parcalar, toplamsiz, ek } }: { satir: Satir }) {
  const yazilan = toplamsiz !== true && sayac?.sayi === 0 ? parcalar.slice(0, 1) : parcalar;
  return (
    <div className="tc-bilgi-satir tc-stok-sayac">
      <dt>{ad}{not !== undefined && <small className="tc-stok-karsi-alt">{not}</small>}</dt>
      <dd>
        <span className="tc-stok-lot-sayilari">{yazilan.map(([p, sayi], sira) => <span key={sira}>{p}: <strong>{typeof sayi === 'number' ? n(sayi) : sayi}</strong></span>)}</span>
        {ek}
        {sayac !== null && sayac.is > 0 && (
          <details className="tc-stok-kart-ayrinti tc-stok-is-hesapsiz">
            <summary>{sayac.is > sayac.isler.length ? `İşler (${n(sayac.is)} işin ilk ${n(sayac.isler.length)} tanesi)` : `İşler (${n(sayac.is)})`}</summary>
            <p className="tc-stok-is-neden tc-stok-sayac-isler">{sayac.isler.map((i) => <Link key={i.emirId} to={`/uretim-emirleri/${String(i.emirId)}`}>{i.emirNo}</Link>)}</p>
          </details>
        )}
      </dd>
    </div>
  );
}

function satirlar(s: NonNullable<LotSayaclari['sayaclar']>): Satir[] {
  const { lotsuz, eksi, yanYana, ustLot, lotSecilen, lotsuzKarar, tutansiz, yazilamayan, tutmayan, kalan, belirsiz, hesaplanamayan } = s;
  return [
    {
      ad: 'Lotsuz yazılan stok hareketi', not: 'Her iş, lotun ilk kaybolduğu yerle sayılır.', sayac: lotsuz, parcalar: [['Hareket', lotsuz.sayi], ['İş', lotsuz.is]],
      ek: lotsuz.nedenler.length > 0 && (
        <ul className="tc-stok-sayac-neden">
          {lotsuz.nedenler.map((x) => (
            <li key={x.neden}>{NEDENLER[x.neden]}: {n(x.is)} iş, {n(x.hareket)} hareket
              {x.neden === 'oteki' && <small className="tc-stok-karsi-alt">{lotsuz.otekiler.map((o) => `${o.baslik} ${n(o.is)}`).join(', ')}{lotsuz.otekiCok && '. Payı yüksek: önce bunlar ayıklanmalı.'}</small>}
            </li>
          ))}
        </ul>
      ),
    },
    { ad: 'Eksiye düşmüş lot', sayac: eksi, parcalar: [['Satır', eksi.sayi], ...(eksi.enEski === null ? [] : [['En eskisi', zamanMetni(eksi.enEski)] as const])] },
    { ad: 'Aynı yerde hem artı hem eksi', not: 'Aynı iş, malzeme ve hâl.', sayac: yanYana, parcalar: [['Yer', yanYana.sayi]] },
    { ad: 'Bölünen işte üst işin lotunda duran', sayac: ustLot, parcalar: [['Satır', ustLot.sayi], ['Hammadde', ustLot.hammadde], ['İşlenmiş parça', ustLot.islenmis]] },
    { ad: 'Lotu programın seçtiği sayım', not: `Son ${n(s.gun)} gün.`, sayac: lotSecilen, parcalar: [['Sayım', lotSecilen.sayi], ['Son bir günde', lotSecilen.sonGun], ['En çok kaç lot arasından seçildi', lotSecilen.enCokAday]] },
    { ad: 'Lota yazılmamış kalite kararı', sayac: lotsuzKarar, toplamsiz: true, parcalar: [['Karar verilmiş, lot bekliyor', lotsuzKarar.kararsizLot], ['Lot hatalı kaydına bağlı değil', lotsuzKarar.kayitsizLot]] },
    {
      ad: 'SmartES’ten yazılamamış sayım', not: 'Sonradan yazılan düşer.', sayac: yazilamayan,
      parcalar: yazilamayan === null ? [] : [['Bekleyen', yazilamayan.sayi], ...yazilamayan.nedenler.map((x) => [YAZILAMAMA[x.neden] ?? 'Başka neden', x.sayi] as const)], ek: yazilamayan === null && 'SmartES kapalı',
    },
    { ad: 'Ürün stoğu sayımla tutmayan biten iş', not: `${n(s.biten)} biten işe bakıldı.`, sayac: tutmayan, parcalar: [['İş', tutmayan.sayi], ['Eksik giren', tutmayan.eksik], ['Fazla giren', tutmayan.fazla], ['Şartlısı serbest giren', tutmayan.sartliEksik]] },
    {
      ad: 'Şartlı adedi tutmayan, hata denemeyen iş', sayac: belirsiz, toplamsiz: true,
      parcalar: [['Şartlısı fazla', belirsiz.sartliFazla], ['Sonradan hurda ya da eksik sayılmış olabilir', belirsiz.sartliDusmus], ['Karar, malzeme girmeden verilmiş', belirsiz.malzemesiz]],
    },
    { ad: 'Ürün hesabı yapılamayan biten iş', sayac: hesaplanamayan, parcalar: hesaplanamayan.nedenler.length === 0 ? [['İş', 0]] : hesaplanamayan.nedenler.map((x) => [ENGELLER[x.neden], x.is] as const) },
    { ad: 'Karar bekleyen ya da reddedilen, kaydı lota bağlı olmayan', not: 'Hata değildir: ilk parça ve uygunsuzluk kaydı bugün lota yazılmıyor.', sayac: tutansiz, parcalar: [['Satır', tutansiz.sayi], ['Lotsuz', tutansiz.lotsuz], ['Lotlu', tutansiz.lotlu]] },
    { ad: 'Biten işte sayılmadan kalan parça', not: 'Hata değildir.', sayac: kalan, parcalar: [['Adet', kalan.sayi], ['İş', kalan.is]] },
  ];
}

export function LotSayaclariKarti({ kayit }: { kayit: LotSayaclari | null }) {
  const BASLIK = 'Lot takibinin koptuğu yerler';
  if (kayit === null) return <Kart baslik={BASLIK}><DurumKutusu durum="bos" mesaj="Gece karşılaştırması kapalı, sayılmadı." /></Kart>;
  if (kayit.zaman === null || kayit.sayaclar === null) return <Kart baslik={BASLIK}><DurumKutusu durum="bos" mesaj="Henüz hesaplanmadı. Her gece 02:00'den sonra hesaplanır." /></Kart>;
  const { bakilan, gun } = kayit.sayaclar;
  return (
    <Kart baslik={`${BASLIK} · ${zamanMetni(kayit.zaman)}`}>
      {!kayit.guncel && <Rozet ton="uyari">Son gecenin hesabı yapılamadı, sayılar eski</Rozet>}
      <p className="tc-stok-not tc-stok-karsi-aciklama">
        Üretim lotuyla yürüyen {n(bakilan)} işe bakıldı: açık olanlar ve son {n(gun)} günde bitenler. Her sayı hata değildir; yalnız bilgidir, bu karttan bir işlem yapılmaz.
        Terminalde ve ekranda reddedilen girişler burada sayılmaz.
      </p>
      <dl className="tc-bilgi">{satirlar(kayit.sayaclar).map((s) => <SayacSatiri key={s.ad} satir={s} />)}</dl>
    </Kart>
  );
}
