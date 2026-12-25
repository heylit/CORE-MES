import { yaziciBaglantisiAcikMi } from '../moduller/etiket-merkezi/disari.ts';
import * as logo from '../moduller/logo/disari.ts';
import { acikOturumlariSay } from '../moduller/oturum/disari.ts';
import * as plan from '../moduller/plan/disari.ts';
import {
  logoBaglantiOkuyucusuKaydet, oturumSayisiOkuyucusuKaydet, planHesapOkuyucusuKaydet, smartesBaglantiOkuyucusuKaydet, stokUyusmazligiOkuyucusuKaydet, stokUyusmazligiSayisiOkuyucusuKaydet, yaziciBaglantiOkuyucusuKaydet,
} from '../moduller/saglik/disari.ts';
import { smartesBaglantisiAcikMi } from '../moduller/smartes/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `saglik` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function saglikBaglari(): Bag[] {
  return [
    bag('plan hesap sayaçları -> sağlık şu an', planHesapOkuyucusuKaydet, plan.planHesapDurumu),
    bag('açık oturum sayısı -> sağlık şu an', oturumSayisiOkuyucusuKaydet, async (db: Db) => (await acikOturumlariSay(db)).reduce((t, o) => t + o.acikOturum, 0)),
    bag('smartes bağlantı durumu -> sağlık dış bağlantılar', smartesBaglantiOkuyucusuKaydet, () => smartesBaglantisiAcikMi()),
    bag('logo bağlantı durumu -> sağlık dış bağlantılar', logoBaglantiOkuyucusuKaydet, () => logo.logoBaglantisiAcikMi()),
    bag('etiket yazıcısı bağlantı durumu -> sağlık dış bağlantılar', yaziciBaglantiOkuyucusuKaydet, () => yaziciBaglantisiAcikMi()),
    bag('stok uyuşmazlığı -> sorun paketi', stokUyusmazligiOkuyucusuKaydet, stok.defterFarkDokumu),
    bag('stok uyuşmazlığı sayısı -> Sistem Merkezi menüsü', stokUyusmazligiSayisiOkuyucusuKaydet, stok.defterFarkiSayisi),
  ];
}
