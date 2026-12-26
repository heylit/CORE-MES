import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import { DurumKutusu, Sekmeler, panelKimligi, sekmeKimligi } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { AcilmayanSayfalar, BakimIsleri, Gidisat, HizBolumu, IzlemeBolumu, Kurulumlar, Testler } from '../sistem/disari.ts';
import { GuvenlikAlarmlar } from './Alarmlar.tsx';
import { BaglantiIzleme } from './BaglantiIzleme.tsx';
import { GuvenlikGenel } from './Durum.tsx';
import { GuvenlikKoruma, GuvenlikKurallar, GuvenlikYoneticiIslemleri } from './Koruma.tsx';
import { GuvenlikGirisler, GuvenlikOturumlar, GuvenlikReddedilenler } from './Takip.tsx';
import './guvenlik.css';

const menu = IKINCI_MENULER.find((m) => m.kok === '/sistem');
if (!menu) throw new Error('Sistem Merkezi ikinci menüsü bulunamadı');
const MADDELER = menu.gruplar[0].maddeler;
type BolumluMadde = Extract<(typeof MADDELER)[number], { bolumler: unknown }>;
type BolumAnahtari<M extends BolumluMadde['anahtar']> = Extract<BolumluMadde, { anahtar: M }>['bolumler'][number]['anahtar'];

// Bölümler menü tanımındadır (genel arama da oradan bulur); şerit yalnız onları çizer, adres değişince ekran değişir.
function Bolumlu<M extends BolumluMadde['anahtar']>({ madde, bolum, children }: { madde: M; bolum: BolumAnahtari<M>; children: ReactNode }) {
  const git = useNavigate();
  const yetki = useYetki();
  const tanim = MADDELER.find((m) => m.anahtar === madde) as BolumluMadde;
  if (!yetki.hazir) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.var(tanim.islem)) return <DurumKutusu durum="bos" mesaj="Bu bölümü görme yetkiniz yok." />;
  const kimlik = `tc-sistem-${madde}`;
  return (
    <div className="tc-guvenlik">
      <Sekmeler<string>
        etiket={`${tanim.baslik} bölümleri`} kimlik={kimlik} secili={bolum} sekmeler={tanim.bolumler}
        sec={(anahtar) => { const b = tanim.bolumler.find((x) => x.anahtar === anahtar); if (b !== undefined) void git(b.yol); }}
      />
      <div role="tabpanel" id={panelKimligi(kimlik, bolum)} aria-labelledby={sekmeKimligi(kimlik, bolum)}>{children}</div>
    </div>
  );
}

export const SistemSorunlar = () => <IzlemeBolumu bolum="sorunlar" />;
export const SistemTestler = () => <Testler />;

export const PerformansEkranlar = () => <Bolumlu madde="performans" bolum="ekranlar"><HizBolumu tur="ekran" /></Bolumlu>;
export const PerformansUclar = () => <Bolumlu madde="performans" bolum="uclar"><HizBolumu tur="uc" /></Bolumlu>;
export const PerformansYuk = () => <Bolumlu madde="performans" bolum="yuk"><Gidisat /><IzlemeBolumu bolum="yuk" /></Bolumlu>;
export const PerformansSuAn = () => <Bolumlu madde="performans" bolum="su-an"><IzlemeBolumu bolum="suan" /></Bolumlu>;
export const PerformansVeritabani = () => <Bolumlu madde="performans" bolum="veritabani"><IzlemeBolumu bolum="veritabani" /></Bolumlu>;
export const PerformansOlculer = () => <Bolumlu madde="performans" bolum="olculer"><IzlemeBolumu bolum="olculer" /></Bolumlu>;
export const PerformansAcilmayan = () => <Bolumlu madde="performans" bolum="acilmayan"><AcilmayanSayfalar /></Bolumlu>;

export const SistemGuvenlik = () => <Bolumlu madde="guvenlik" bolum="genel"><GuvenlikGenel /></Bolumlu>;
export const SistemAlarmlar = () => <Bolumlu madde="guvenlik" bolum="alarmlar"><GuvenlikAlarmlar /></Bolumlu>;
export const SistemGirisler = () => <Bolumlu madde="guvenlik" bolum="girisler"><GuvenlikGirisler /></Bolumlu>;
export const SistemOturumlar = () => <Bolumlu madde="guvenlik" bolum="oturumlar"><GuvenlikOturumlar /></Bolumlu>;
export const SistemReddedilen = () => <Bolumlu madde="guvenlik" bolum="reddedilen"><GuvenlikReddedilenler /></Bolumlu>;
export const SistemKoruma = () => <Bolumlu madde="guvenlik" bolum="koruma"><GuvenlikKoruma /></Bolumlu>;
export const SistemKurallar = () => <Bolumlu madde="guvenlik" bolum="kurallar"><GuvenlikKurallar /></Bolumlu>;
export const SistemYoneticiIslemleri = () => <Bolumlu madde="guvenlik" bolum="yonetici-islemleri"><GuvenlikYoneticiIslemleri /></Bolumlu>;

export const SistemBakim = () => <Bolumlu madde="bakim" bolum="isler"><BakimIsleri /></Bolumlu>;
export const BakimKurulumlar = () => <Bolumlu madde="bakim" bolum="kurulumlar"><Kurulumlar /></Bolumlu>;
export const BakimKapanmalar = () => <Bolumlu madde="bakim" bolum="kapanmalar"><IzlemeBolumu bolum="kapanmalar" /></Bolumlu>;
export const BakimDisBaglantilar = () => <Bolumlu madde="bakim" bolum="dis-baglantilar"><IzlemeBolumu bolum="dis" /></Bolumlu>;
export const BakimBaglantilar = () => <Bolumlu madde="bakim" bolum="baglantilar"><BaglantiIzleme /></Bolumlu>;
export const BakimGunluk = () => <Bolumlu madde="bakim" bolum="gunluk"><IzlemeBolumu bolum="gunluk" /></Bolumlu>;
