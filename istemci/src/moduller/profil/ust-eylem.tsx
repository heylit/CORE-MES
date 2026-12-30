import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Simge } from '../../ortak/arayuz/index.ts';
import { gorunenKonular, tanitimKonulari } from '../../ortak/rota/tanitim.ts';
import { useHesapMaddesiDurumu, useHesaptanSayfayaGit, type UstEylem, type UstEylemOzellikleri } from '../../ortak/rota/ust-eylemler.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { GeriBildirimPenceresi } from './GeriBildirimPenceresi.tsx';
import { TANITIM_YOLU } from './Tanitim.tsx';
import { TemaEsitleyici } from './tema-tercihi.ts';
import { WIDGET_EYLEMI, WidgetEylemi } from './widget-tercihi.tsx';
import './profil.css';

function GeriBildirimDugmesi({ acmaIstegi = 0 }: UstEylemOzellikleri) {
  const [acik, acikYaz] = useState(false);
  useEffect(() => { if (acmaIstegi > 0) acikYaz(true); }, [acmaIstegi]);
  return (
    <>
      <button type="button" className="tc-kabuk-tema" onClick={() => acikYaz(true)} aria-haspopup="dialog" aria-label="Şikayet, istek ve öneri" title="Şikayet, istek ve öneri">
        <Simge ad="edit" />
      </button>
      {acik && <GeriBildirimPenceresi kapat={() => acikYaz(false)} />}
    </>
  );
}

// Tanıtım (3535 a): Hesap menüsünden açılır; sayfa Profilim'in altındadır. Kişinin açabildiği hiçbir ekranın konusu yoksa madde çizilmez.
function TanitimDugmesi({ acmaIstegi = 0 }: UstEylemOzellikleri) {
  const git = useNavigate();
  useHesaptanSayfayaGit(TANITIM_YOLU, acmaIstegi);
  const konuYok = gorunenKonular(tanitimKonulari, useOturum().data?.islemler ?? []).length === 0;
  useHesapMaddesiDurumu('tanitim', konuYok);
  if (konuYok) return null;
  return (
    <button type="button" className="tc-kabuk-tema" onClick={() => { void git(TANITIM_YOLU); }} aria-label="Tanıtım" title="Tanıtım">
      <Simge ad="play" />
    </button>
  );
}

// Her çalışanın Hesap menüsünde (516 a; seyrek kullanılır, çubukta yer tutmaz): gönderme yalnız oturum ister, kişi sunucuda
// oturumdan alınır.
export const ustEylemler: readonly UstEylem[] = [{
  anahtar: 'geri-bildirim', sira: 90, islem: 'oturum', yer: 'hesap', hesapMaddesi: { baslik: 'Şikayet, istek ve öneri', simge: 'edit' },
  dugme: GeriBildirimDugmesi,
}, {
  // Görünür düğmesi yoktur: giren kişinin temasını profilinden uygular, seçimini profiline yazar (2072 a).
  anahtar: 'tema-tercihi', sira: 91, islem: 'oturum', dugme: TemaEsitleyici,
}, {
  // Widget (5371, 5644, 5645): ayarı kapalı kişiyi Profilim'deki karta götürür; açıkken masaüstü penceresini açar ve kapatır,
  // pencerenin olmadığı tarayıcıda sayfa içi paneli gösterir.
  anahtar: WIDGET_EYLEMI, sira: 79, islem: 'oturum', yer: 'hesap', hesapMaddesi: { baslik: 'Masaüstü widget’ı', simge: 'grid' }, dugme: WidgetEylemi,
}, {
  anahtar: 'tanitim', sira: 85, islem: 'oturum', yer: 'hesap', hesapMaddesi: { baslik: 'Tanıtım', simge: 'play' }, dugme: TanitimDugmesi,
}];
