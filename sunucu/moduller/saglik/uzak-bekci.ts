import { isIPv4 } from 'node:net';
import { kurumIciMi } from '#cekirdek/kurum-ici.ts';
import type { UzakBekci } from '#paylasilan/sozlesme/saglik.ts';

// İkinci bilgisayardaki bekçinin son yoklaması (kart 5110; `araclar/dis-bekci.ts --uzak`). Yalnız bellekte: kalıcı kayıt tutulmaz.
export const UZAK_BEKCI_DEGISKENI = 'TMIV2_UZAK_BEKCI_IP';
const TARAYICI = 'TMIV2-Uzak-Bekci';
export const SESSIZLIK_SINIRI_MS = 2 * 60 * 60_000;

export class UzakBekciIzi {
  private son: number | null = null;
  private readonly acilis: number;
  private readonly simdi: () => number;
  private readonly adresOku: () => string;

  constructor(simdi: () => number = Date.now, adresOku: () => string = () => process.env[UZAK_BEKCI_DEGISKENI]?.trim() ?? '') {
    this.simdi = simdi;
    this.adresOku = adresOku;
    this.acilis = simdi();
  }

  // `ip` kapının güvendiği istemci adresidir. Aynı bilgisayarda açık ekran da sağlık ucunu sorar; bekçi sayılmaz.
  yoklandi(ip: string, tarayici: string | null): void {
    if (tarayici === TARAYICI && ip.replace(/^::ffff:/, '') === this.adresOku()) this.son = this.simdi();
  }

  oku(): UzakBekci {
    const adres = this.adresOku();
    const son = this.son === null ? null : new Date(this.son).toISOString();
    if (adres === '') return { durum: 'kurulu-degil', son: null };
    if (!isIPv4(adres) || !kurumIciMi(adres)) return { durum: 'ayar-hatali', son: null };
    if (this.simdi() - (this.son ?? this.acilis) >= SESSIZLIK_SINIRI_MS) return { durum: 'sustu', son };
    return { durum: this.son === null ? 'bilinmiyor' : 'yokluyor', son };
  }
}

export const surecUzakBekcisi = new UzakBekciIzi();
