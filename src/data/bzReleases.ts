export type ReleaseArtist =
  | "B'z"
  | '稲葉浩志'
  | '松本孝弘'
  | 'INABA/SALAS'
  | 'TMG';

export type ReleaseCategory =
  | 'Single'
  | 'Album'
  | 'Mini Album'
  | 'Best Album'
  | 'Blu-ray/DVD/VIDEO'
  | 'Digital'
  | 'Other';

export interface BzReleaseItem {
  mmdd: string; // 'MM-DD'
  year: number;
  title: string;
  category: ReleaseCategory;
  artist?: ReleaseArtist; // 未指定時は "B'z"
  href?: string;
}

export const BZ_RELEASES: readonly BzReleaseItem[] = [
  // ==========================================
  // 1月
  // ==========================================
  { mmdd: '01-13', year: 2016, title: '羽', category: 'Single', artist: '稲葉浩志', href: 'inaba_17.html' },
  { mmdd: '01-14', year: 2015, title: '有頂天', category: 'Single', href: 'sg_51.html' },
  { mmdd: '01-16', year: 2013, title: 'Live Life', category: 'Digital', artist: '松本孝弘', href: 'tak_11.html' },
  { mmdd: '01-16', year: 2025, title: '鞭', category: 'Digital', href: 'digital_07.html' },
  { mmdd: '01-18', year: 2017, title: 'CHUBBY GROOVE', category: 'Album', artist: 'INABA/SALAS', href: 'inaba_salas_01.html' },
  { mmdd: '01-25', year: 2006, title: '衝動', category: 'Single', href: 'sg_40.html' },
  { mmdd: '01-28', year: 2023, title: 'BANTAM', category: 'Digital', artist: '稲葉浩志', href: 'inaba_20.html' },
  { mmdd: '01-29', year: 1997, title: 'マグマ', category: 'Album', artist: '稲葉浩志', href: 'inaba_01.html' },
  { mmdd: '01-29', year: 2014, title: 'B\'z LIVE-GYM Pleasure 2013 ENDLESS SUMMER -XXV BEST- 【通常盤】', category: 'Blu-ray/DVD/VIDEO', href: 'movie_19_2.html' },
  { mmdd: '01-29', year: 2014, title: 'B\'z LIVE-GYM Pleasure 2013 ENDLESS SUMMER -XXV BEST- 【完全盤】', category: 'Blu-ray/DVD/VIDEO', href: 'movie_19.html' },
  { mmdd: '01-30', year: 2013, title: "B'z LIVE-GYM 2008 -ACTION-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_16.html' },

  // ==========================================
  // 2月
  // ==========================================
  { mmdd: '02-08', year: 2017, title: 'Electric Island, Acoustic Sea', category: 'Album', artist: '松本孝弘', href: 'tak_td_01.html' },
  { mmdd: '02-09', year: 1994, title: "Don't Leave Me", category: 'Single', href: 'sg_14.html' },
  { mmdd: '02-09', year: 2000, title: '今夜月の見える丘に', category: 'Single', href: 'sg_27.html' },
  { mmdd: '02-16', year: 2011, title: 'Koshi Inaba LIVE 2010 ～enII～', category: 'Blu-ray/DVD/VIDEO', artist: '稲葉浩志', href: 'inaba_10.html' },
  { mmdd: '02-19', year: 1992, title: "B'z TV Style SONGLESS VERSION", category: 'Other', href: 'other_01.html' },
  { mmdd: '02-20', year: 2008, title: "B'z LIVE in なんば", category: 'Blu-ray/DVD/VIDEO', href: 'movie_10.html' },
  { mmdd: '02-21', year: 1990, title: 'BREAK THROUGH', category: 'Album', href: 'al_03.html' },
  { mmdd: '02-21', year: 1990, title: 'LADY-GO-ROUND', category: 'Single', href: 'sg_03.html' },
  { mmdd: '02-23', year: 2000, title: "B'z The “Mixture”", category: 'Best Album', href: 'best_03.html' },
  { mmdd: '02-24', year: 2016, title: 'B’z LIVE-GYM 2015 -EPIC NIGHT-', category: 'Blu-ray/DVD/VIDEO', href: 'movie_20.html' },
  { mmdd: '02-25', year: 2004, title: 'Typhoon No.15 ～B\'z LIVE-GYM The Final Pleasure“IT\'S SHOWTIME!!” in 渚園～', category: 'Blu-ray/DVD/VIDEO', href: 'movie_08.html' },
  { mmdd: '02-25', year: 2009, title: "B'z LIVE-GYM Pleasure 2008 -GLORY DAYS-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_13.html' },
  { mmdd: '02-26', year: 2014, title: '念書', category: 'Digital', artist: '稲葉浩志', href: 'inaba_11.html' },
  { mmdd: '02-26', year: 2020, title: 'B’z LIVE-GYM 2019-Whole Lotta NEW LOVE-', category: 'Blu-ray/DVD/VIDEO', href: 'movie_23.html' },
  { mmdd: '02-26', year: 2025, title: 'ATOMIC CHIHUAHUA', category: 'Album', artist: 'INABA/SALAS', href: 'inaba_salas_03.html' },
  { mmdd: '02-27', year: 2002, title: '華', category: 'Album', artist: '松本孝弘', href: 'tak_09.html' },
  { mmdd: '02-27', year: 2002, title: '西辺来龍 DRAGON FROM THE WEST', category: 'Album', artist: '松本孝弘', href: 'tak_08.html' },
  { mmdd: '02-27', year: 2013, title: "B'z LIVE-GYM 2005 -CIRCLE OF ROCK-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_17.html' },

  // ==========================================
  // 3月
  // ==========================================
  { mmdd: '03-02', year: 1994, title: 'The 7th Blues', category: 'Album', href: 'al_07.html' },
  { mmdd: '03-04', year: 2015, title: 'EPIC DAY', category: 'Album', href: 'al_19.html' },
  { mmdd: '03-05', year: 1997, title: 'FIREBALL', category: 'Single', href: 'sg_21.html' },
  { mmdd: '03-06', year: 1996, title: 'ミエナイチカラ ～INVISIBLE ONE～ / MOVE', category: 'Single', href: 'sg_19.html' },
  { mmdd: '03-06', year: 2026, title: 'タッチ', category: 'Digital', artist: '稲葉浩志', href: 'inaba_25.html' },
  { mmdd: '03-09', year: 2005, title: '愛のバクダン', category: 'Single', href: 'sg_38.html' },
  { mmdd: '03-13', year: 2019, title: 'B’z LIVE-GYM Pleasure 2018-HINOTORI-', category: 'Blu-ray/DVD/VIDEO', href: 'movie_22.html' },
  { mmdd: '03-14', year: 2001, title: 'ultra soul', category: 'Single', href: 'sg_31.html' },
  { mmdd: '03-14', year: 2001, title: 'LIVE RIPPER', category: 'Blu-ray/DVD/VIDEO', href: 'movie_03.html' },
  { mmdd: '03-14', year: 2001, title: '"BUZZ!!" THE MOVIE', category: 'Blu-ray/DVD/VIDEO', href: 'movie_04.html' },
  { mmdd: '03-14', year: 2001, title: 'The true meaning of “Brotherhood”?', category: 'Blu-ray/DVD/VIDEO', href: 'movie_05.html' },
  { mmdd: '03-17', year: 1993, title: '愛のままにわがままに 僕は君だけを傷つけない', category: 'Single', href: 'sg_12.html' },
  { mmdd: '03-18', year: 1992, title: '#1090 ～Thousand Dreams～', category: 'Single', artist: '松本孝弘', href: 'tak_03.html' },
  { mmdd: '03-25', year: 1999, title: 'THE CHANGING', category: 'Single', artist: '松本孝弘', href: 'tak_06.html' },
  { mmdd: '03-26', year: 2003, title: "IT'S SHOWTIME!!", category: 'Single', href: 'sg_34.html' },
  { mmdd: '03-26', year: 2014, title: '泣きながら', category: 'Digital', artist: '稲葉浩志', href: 'inaba_12.html' },
  { mmdd: '03-27', year: 1991, title: 'LADY NAVIGATION', category: 'Single', href: 'sg_08.html' },
  { mmdd: '03-27', year: 2013, title: "B'z LIVE-GYM 2001 -ELEVEN-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_18.html' },
  { mmdd: '03-31', year: 2004, title: 'OH JAPAN ～OUR TIME IS NOW～', category: 'Single', artist: 'TMG', href: 'tak_tmg_01.html' },

  // ==========================================
  // 4月
  // ==========================================
  { mmdd: '04-03', year: 2024, title: "B'z LIVE-GYM Pleasure 2023 -STARS-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_27.html' },
  { mmdd: '04-04', year: 2012, title: 'GO FOR IT, BABY-キオクの山脈-', category: 'Single', href: 'sg_50.html' },
  { mmdd: '04-04', year: 2012, title: 'Into Free -Dangan-', category: 'Digital', href: 'digital_01.html' },
  { mmdd: '04-06', year: 2005, title: 'THE CIRCLE', category: 'Album', href: 'al_14.html' },
  { mmdd: '04-06', year: 2016, title: 'enigma', category: 'Album', artist: '松本孝弘', href: 'tak_13.html' },
  { mmdd: '04-08', year: 1998, title: 'さまよえる蒼い弾丸', category: 'Single', href: 'sg_24.html' },
  { mmdd: '04-08', year: 2026, title: 'Heaven Knows', category: 'Digital', href: 'digital_08.html' },
  { mmdd: '04-09', year: 2025, title: "Tiger's Eye", category: 'Digital', artist: '松本孝弘', href: 'tak_20.html' },
  { mmdd: '04-12', year: 2006, title: 'ゆるぎないものひとつ', category: 'Single', href: 'sg_41.html' },
  { mmdd: '04-13', year: 2011, title: 'さよなら傷だらけの日々よ', category: 'Single', href: 'sg_48.html' },
  { mmdd: '04-14', year: 1999, title: "KNOCKIN' “T” AROUND", category: 'Album', artist: '松本孝弘', href: 'tak_07.html' },
  { mmdd: '04-15', year: 2020, title: 'Maximum Huavo', category: 'Album', artist: 'INABA/SALAS', href: 'inaba_salas_02.html' },
  { mmdd: '04-16', year: 2008, title: 'BURN -フメツノフェイス-', category: 'Single', href: 'sg_45.html' },
  { mmdd: '04-22', year: 1992, title: 'Wanna Go Home', category: 'Album', artist: '松本孝弘', href: 'tak_04.html' },
  { mmdd: '04-23', year: 2014, title: 'Stay Free', category: 'Digital', artist: '稲葉浩志', href: 'inaba_13.html' },
  { mmdd: '04-30', year: 2014, title: 'New Horizon', category: 'Album', artist: '松本孝弘', href: 'tak_12.html' },

  // ==========================================
  // 5月
  // ==========================================
  { mmdd: '05-03', year: 2024, title: 'BATTLEBOX', category: 'Digital', artist: '松本孝弘', href: 'tak_17.html' },
  { mmdd: '05-05', year: 2004, title: 'BANZAI', category: 'Single', href: 'sg_36.html' },
  { mmdd: '05-09', year: 2007, title: '永遠の翼', category: 'Single', href: 'sg_43.html' },
  { mmdd: '05-10', year: 2024, title: 'GLORIOUS 70', category: 'Digital', artist: '松本孝弘', href: 'tak_18.html' },
  { mmdd: '05-15', year: 1996, title: 'Real Thing Shakes', category: 'Single', href: 'sg_20.html' },
  { mmdd: '05-15', year: 1996, title: "Rock'n Roll Standard Club", category: 'Album', artist: '松本孝弘', href: 'tak_at_01.html' },
  { mmdd: '05-20', year: 1998, title: 'B\'z The Best “Pleasure”', category: 'Best Album', href: 'best_01.html' },
  { mmdd: '05-21', year: 1988, title: 'Thousand Wave', category: 'Album', artist: '松本孝弘', href: 'tak_01.html' },
  { mmdd: '05-21', year: 1989, title: 'OFF THE LOCK', category: 'Album', href: 'al_02.html' },
  { mmdd: '05-21', year: 1989, title: '君の中で踊りたい', category: 'Single', href: 'sg_02.html' },
  { mmdd: '05-21', year: 2014, title: 'Singing Bird', category: 'Album', artist: '稲葉浩志', href: 'inaba_14.html' },
  { mmdd: '05-24', year: 2000, title: 'May', category: 'Single', href: 'sg_28.html' },
  { mmdd: '05-25', year: 1990, title: 'BE THERE', category: 'Single', href: 'sg_04.html' },
  { mmdd: '05-26', year: 2023, title: 'Stray Hearts', category: 'Digital', artist: '稲葉浩志', href: 'inaba_21.html' },
  { mmdd: '05-27', year: 1992, title: "BLOWIN'", category: 'Single', href: 'sg_10.html' },
  { mmdd: '05-28', year: 2025, title: 'TMG LIVE 2024 -Still Dodging The Bullet-', category: 'Blu-ray/DVD/VIDEO', artist: 'TMG', href: 'tak_tmg_05.html' },
  { mmdd: '05-29', year: 1991, title: 'MARS', category: 'Mini Album', href: 'mini_03.html' },
  { mmdd: '05-29', year: 2019, title: 'NEW LOVE', category: 'Album', href: 'al_21.html' },
  { mmdd: '05-30', year: 2012, title: "B'z LIVE-GYM 2011 -C'mon-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_15.html' },
  { mmdd: '05-31', year: 1995, title: 'ねがい', category: 'Single', href: 'sg_16.html' },

  // ==========================================
  // 6月
  // ==========================================
  { mmdd: '06-01', year: 2011, title: "Don't Wanna Lie", category: 'Single', href: 'sg_49.html' },
  { mmdd: '06-01', year: 2026, title: '完全無欠', category: 'Digital', href: 'digital_09.html' },
  { mmdd: '06-02', year: 1993, title: '裸足の女神', category: 'Single', href: 'sg_13.html' },
  { mmdd: '06-02', year: 2010, title: 'TAKE YOUR PICK', category: 'Album', artist: '松本孝弘', href: 'tak_cp_01.html' },
  { mmdd: '06-05', year: 2002, title: '熱き鼓動の果て', category: 'Single', href: 'sg_33.html' },
  { mmdd: '06-07', year: 2006, title: 'SPLASH!', category: 'Single', href: 'sg_42.html' },
  { mmdd: '06-09', year: 1999, title: 'ギリギリchop', category: 'Single', href: 'sg_26.html' },
  { mmdd: '06-10', year: 2015, title: 'RED', category: 'Single', href: 'sg_52.html' },
  { mmdd: '06-11', year: 2003, title: 'K I', category: 'Single', artist: '稲葉浩志', href: 'inaba_04.html' },
  { mmdd: '06-12', year: 2013, title: 'B\'z The Best XXV 1988-1998', category: 'Best Album', href: 'best_08.html' },
  { mmdd: '06-12', year: 2013, title: 'B\'z The Best XXV 1999-2012', category: 'Best Album', href: 'best_09.html' },
  { mmdd: '06-13', year: 1990, title: '太陽のKomachi Angel', category: 'Single', href: 'sg_05.html' },
  { mmdd: '06-14', year: 2017, title: '声明 / Still Alive', category: 'Single', href: 'sg_53.html' },
  { mmdd: '06-14', year: 2023, title: "B'z LIVE-GYM 2022 -Highway X-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_26.html' },
  { mmdd: '06-18', year: 2008, title: 'B\'z The Best“ULTRA Pleasure”', category: 'Best Album', href: 'best_06.html' },
  { mmdd: '06-20', year: 2012, title: 'Strings Of My Soul', category: 'Album', artist: '松本孝弘', href: 'tak_10.html' },
  { mmdd: '06-21', year: 1990, title: 'WICKED BEAT', category: 'Mini Album', href: 'mini_02.html' },
  { mmdd: '06-23', year: 2004, title: 'TMG I', category: 'Album', artist: 'TMG', href: 'tak_tmg_02.html' },
  { mmdd: '06-23', year: 2010, title: 'Okay', category: 'Single', artist: '稲葉浩志', href: 'inaba_08.html' },
  { mmdd: '06-26', year: 2024, title: '只者', category: 'Album', artist: '稲葉浩志', href: 'inaba_22.html' },
  { mmdd: '06-28', year: 2006, title: 'MONSTER', category: 'Album', href: 'al_15.html' },

  // ==========================================
  // 7月
  // ==========================================
  { mmdd: '07-03', year: 2002, title: 'GREEN', category: 'Album', href: 'al_12.html' },
  { mmdd: '07-04', year: 2018, title: 'B’z LIVE-GYM 2017-2018“LIVE DINOSAUR”', category: 'Blu-ray/DVD/VIDEO', href: 'movie_21.html' },
  { mmdd: '07-07', year: 1995, title: 'love me, I love you', category: 'Single', href: 'sg_17.html' },
  { mmdd: '07-08', year: 1998, title: 'HOME', category: 'Single', href: 'sg_25.html' },
  { mmdd: '07-09', year: 1997, title: 'Calling', category: 'Single', href: 'sg_22.html' },
  { mmdd: '07-12', year: 2000, title: 'juice', category: 'Single', href: 'sg_29.html' },
  { mmdd: '07-12', year: 2023, title: 'STARS', category: 'Single', href: 'sg_54.html' },
  { mmdd: '07-14', year: 1999, title: 'Brotherhood', category: 'Album', href: 'al_10.html' },
  { mmdd: '07-14', year: 2004, title: 'Wonderland', category: 'Single', artist: '稲葉浩志', href: 'inaba_05.html' },
  { mmdd: '07-16', year: 2003, title: '野性のENERGY', category: 'Single', href: 'sg_35.html' },
  { mmdd: '07-25', year: 2012, title: "B'z", category: 'Digital', href: 'digital_02.html' },
  { mmdd: '07-26', year: 2023, title: 'EPIC MATCH ～ the match everyone wanted ～', category: 'Digital', artist: '松本孝弘', href: 'tak_16.html' },
  { mmdd: '07-27', year: 2011, title: "C'mon", category: 'Album', href: 'al_18.html' },
  { mmdd: '07-28', year: 2010, title: 'B\'z LIVE-GYM 2010 "Ain\'t No Magic" at TOKYO DOME', category: 'Blu-ray/DVD/VIDEO', href: 'movie_14.html' },
  { mmdd: '07-30', year: 2014, title: 'Saturday', category: 'Digital', artist: '稲葉浩志', href: 'inaba_15.html' },

  // ==========================================
  // 8月
  // ==========================================
  { mmdd: '08-02', year: 2000, title: 'once upon a time in 横浜 〜B’z LIVE-GYM ’99 “Brotherhood”〜', category: 'Blu-ray/DVD/VIDEO', href: 'movie_06.html' },
  { mmdd: '08-03', year: 2016, title: 'Koshi Inaba LIVE 2016 ～enIII～', category: 'Blu-ray/DVD/VIDEO', artist: '稲葉浩志', href: 'inaba_18.html' },
  { mmdd: '08-05', year: 2009, title: 'イチブトゼンブ / DIVE', category: 'Single', href: 'sg_46.html' },
  { mmdd: '08-08', year: 2001, title: 'GOLD', category: 'Single', href: 'sg_32.html' },
  { mmdd: '08-10', year: 2005, title: 'OCEAN', category: 'Single', href: 'sg_39.html' },
  { mmdd: '08-10', year: 2022, title: 'Highway X', category: 'Album', href: 'al_22.html' },
  { mmdd: '08-18', year: 2010, title: 'Hadou', category: 'Album', artist: '稲葉浩志', href: 'inaba_09.html' },
  { mmdd: '08-24', year: 2016, title: 'YELLOW', category: 'Digital', artist: '稲葉浩志', href: 'inaba_19.html' },
  { mmdd: '08-25', year: 2021, title: 'B’z SHOWCASE 2020 -5 ERAS 8820- Day1', category: 'Blu-ray/DVD/VIDEO', href: 'movie_24.html' },
  { mmdd: '08-27', year: 2003, title: '異邦人', category: 'Single', artist: '松本孝弘', href: 'tak_solo_01.html' },
  { mmdd: '08-27', year: 2025, title: 'Koshi Inaba LIVE 2024 ～enⅣ～', category: 'Blu-ray/DVD/VIDEO', artist: '稲葉浩志', href: 'inaba_23.html' },
  { mmdd: '08-28', year: 2024, title: 'THE HIT PARADE II', category: 'Album', artist: '松本孝弘', href: 'tak_solo_04.html' },

  // ==========================================
  // 9月
  // ==========================================
  { mmdd: '09-01', year: 2004, title: 'ARIGATO', category: 'Single', href: 'sg_37.html' },
  { mmdd: '09-02', year: 2020, title: 'Bluesman', category: 'Album', artist: '松本孝弘', href: 'tak_15.html' },
  { mmdd: '09-04', year: 2024, title: 'THE HIT PARADE', category: 'Digital', artist: '松本孝弘', href: 'tak_19.html' },
  { mmdd: '09-17', year: 2003, title: 'BIG MACHINE', category: 'Album', href: 'al_13.html' },
  { mmdd: '09-17', year: 2008, title: 'B\'z The Best“ULTRA Treasure”', category: 'Best Album', href: 'best_07.html' },
  { mmdd: '09-18', year: 2024, title: 'TMG II', category: 'Album', artist: 'TMG', href: 'tak_tmg_04.html' },
  { mmdd: '09-20', year: 1998, title: 'B\'z The Best “Treasure”', category: 'Best Album', href: 'best_02.html' },
  { mmdd: '09-21', year: 1988, title: 'だからその手を離して', category: 'Single', href: 'sg_01.html' },
  { mmdd: '09-21', year: 1988, title: "B'z", category: 'Album', href: 'al_01.html' },
  { mmdd: '09-21', year: 2016, title: 'Tak Matsumoto Tour 2016 -The Voyage- at 日本武道館', category: 'Blu-ray/DVD/VIDEO', artist: '松本孝弘', href: 'tak_14.html' },
  { mmdd: '09-22', year: 2004, title: 'Peace Of Mind', category: 'Album', artist: '稲葉浩志', href: 'inaba_06.html' },
  { mmdd: '09-22', year: 2026, title: 'RIZAN', category: 'Digital', artist: '稲葉浩志', href: 'inaba_26.html' },
  { mmdd: '09-24', year: 2025, title: 'Koshi Inaba LIVE 2024 〜en-Zepp 1〜', category: 'Blu-ray/DVD/VIDEO', artist: '稲葉浩志', href: 'inaba_24.html' },
  { mmdd: '09-25', year: 1991, title: "'88 ～ Love Story / Love Ya", category: 'Single', artist: '松本孝弘', href: 'tak_02.html' },

  // ==========================================
  // 10月
  // ==========================================
  { mmdd: '10-01', year: 2021, title: 'UNITE', category: 'Digital', href: 'digital_05.html' },
  { mmdd: '10-03', year: 1990, title: 'Easy Come, Easy Go!', category: 'Single', href: 'sg_06.html' },
  { mmdd: '10-03', year: 2007, title: 'SUPER LOVE SONG', category: 'Single', href: 'sg_44.html' },
  { mmdd: '10-04', year: 2000, title: 'RING', category: 'Single', href: 'sg_30.html' },
  { mmdd: '10-04', year: 2016, title: '世界はあなたの色になる', category: 'Digital', href: 'digital_03.html' },
  { mmdd: '10-07', year: 1992, title: 'ZERO', category: 'Single', href: 'sg_11.html' },
  { mmdd: '10-07', year: 1996, title: 'Thousand Wave Plus', category: 'Album', artist: '松本孝弘', href: 'tak_05.html' },
  { mmdd: '10-07', year: 2024, title: 'イルミネーション', category: 'Digital', href: 'digital_06.html' },
  { mmdd: '10-08', year: 1997, title: 'Liar! Liar!', category: 'Single', href: 'sg_23.html' },
  { mmdd: '10-08', year: 2003, title: 'イミテイション・ゴールド', category: 'Single', artist: '松本孝弘', href: 'tak_solo_02.html' },
  { mmdd: '10-08', year: 2025, title: 'Tiger’s Eye', category: 'Single', artist: '松本孝弘', href: 'tak_21.html' },
  { mmdd: '10-09', year: 2002, title: '志庵', category: 'Album', artist: '稲葉浩志', href: 'inaba_03.html' },
  { mmdd: '10-11', year: 1995, title: 'LOVE PHANTOM', category: 'Single', href: 'sg_18.html' },
  { mmdd: '10-14', year: 2009, title: 'MY LONELY TOWN', category: 'Single', href: 'sg_47.html' },
  { mmdd: '10-14', year: 2026, title: 'TMG Ⅲ SAYONARA', category: 'Album', artist: 'TMG', href: 'tak_tmg_06.html' },
  { mmdd: '10-19', year: 2005, title: 'House Of Strings', category: 'Album', artist: '松本孝弘', href: 'tak_hos_02.html' },
  { mmdd: '10-21', year: 1989, title: 'BAD COMMUNICATION', category: 'Mini Album', href: 'mini_01.html' },
  { mmdd: '10-24', year: 1990, title: '愛しい人よGood Night...', category: 'Single', href: 'sg_07.html' },
  { mmdd: '10-27', year: 2010, title: 'Larry Carlton & Tak Matsumoto LIVE 2010 “TAKE YOUR PICK” at BLUE NOTE TOKYO', category: 'Blu-ray/DVD/VIDEO', artist: '松本孝弘', href: 'tak_cp_02.html' },
  { mmdd: '10-28', year: 1992, title: 'RUN', category: 'Album', href: 'al_06.html' },
  { mmdd: '10-30', year: 1991, title: 'ALONE', category: 'Single', href: 'sg_09.html' },

  // ==========================================
  // 11月
  // ==========================================
  { mmdd: '11-07', year: 1990, title: 'RISKY', category: 'Album', href: 'al_04.html' },
  { mmdd: '11-12', year: 2025, title: 'FYOP', category: 'Album', href: 'al_23.html' },
  { mmdd: '11-18', year: 2009, title: 'MAGIC', category: 'Album', href: 'al_17.html' },
  { mmdd: '11-18', year: 2015, title: 'Koshi Inaba LIVE 2014 ～en-ball～', category: 'Blu-ray/DVD/VIDEO', artist: '稲葉浩志', href: 'inaba_16.html' },
  { mmdd: '11-19', year: 1997, title: 'SURVIVE', category: 'Album', href: 'al_09.html' },
  { mmdd: '11-21', year: 1994, title: 'MOTEL', category: 'Single', href: 'sg_15.html' },
  { mmdd: '11-22', year: 1995, title: 'LOOSE', category: 'Album', href: 'al_08.html' },
  { mmdd: '11-23', year: 2016, title: 'フキアレナサイ', category: 'Digital', href: 'digital_04.html' },
  { mmdd: '11-24', year: 2004, title: 'Theatre Of Strings', category: 'Album', artist: '松本孝弘', href: 'tak_hos_01.html' },
  { mmdd: '11-25', year: 1996, title: 'FRIENDS II', category: 'Mini Album', href: 'mini_05.html' },
  { mmdd: '11-26', year: 2003, title: 'THE HIT PARADE', category: 'Album', artist: '松本孝弘', href: 'tak_solo_03.html' },
  { mmdd: '11-27', year: 1991, title: 'IN THE LIFE', category: 'Album', href: 'al_05.html' },
  { mmdd: '11-27', year: 2002, title: 'a BEAUTIFUL REEL. B\'z LIVE-GYM 2002 GREEN ～GO★FIGHT★WIN～', category: 'Blu-ray/DVD/VIDEO', href: 'movie_07.html' },
  { mmdd: '11-29', year: 2017, title: 'DINOSAUR', category: 'Album', href: 'al_20.html' },
  { mmdd: '11-30', year: 2005, title: 'B\'z The Best “Pleasure II”', category: 'Best Album', href: 'best_05.html' },

  // ==========================================
  // 12月
  // ==========================================
  { mmdd: '12-05', year: 2007, title: 'ACTION', category: 'Album', href: 'al_16.html' },
  { mmdd: '12-06', year: 2000, title: 'ELEVEN', category: 'Album', href: 'al_11.html' },
  { mmdd: '12-08', year: 1993, title: 'LIVE RIPPER', category: 'Blu-ray/DVD/VIDEO', href: 'movie_03.html' },
  { mmdd: '12-08', year: 1999, title: 'The true meaning of “Brotherhood”?', category: 'Blu-ray/DVD/VIDEO', href: 'movie_05.html' },
  { mmdd: '12-08', year: 2021, title: 'FRIENDS III', category: 'Mini Album', href: 'mini_06.html' },
  { mmdd: '12-09', year: 1992, title: 'FRIENDS', category: 'Mini Album', href: 'mini_04.html' },
  { mmdd: '12-10', year: 2008, title: 'B\'z LIVE-GYM Hidden Pleasure ～Typhoon No.20～', category: 'Blu-ray/DVD/VIDEO', href: 'movie_12.html' },
  { mmdd: '12-11', year: 1991, title: 'JUST ANOTHER LIFE', category: 'Blu-ray/DVD/VIDEO', href: 'movie_02.html' },
  { mmdd: '12-11', year: 2002, title: "The Ballads 〜Love & B'z〜", category: 'Best Album', href: 'best_04.html' },
  { mmdd: '12-14', year: 2022, title: "B'z presents LIVE FRIENDS", category: 'Blu-ray/DVD/VIDEO', href: 'movie_25.html' },
  { mmdd: '12-15', year: 2004, title: 'Dodge The Bullet', category: 'Blu-ray/DVD/VIDEO', artist: 'TMG', href: 'tak_tmg_03.html' },
  { mmdd: '12-16', year: 1990, title: 'FILM RISKY', category: 'Blu-ray/DVD/VIDEO', href: 'movie_01.html' },
  { mmdd: '12-16', year: 1998, title: '遠くまで', category: 'Single', artist: '稲葉浩志', href: 'inaba_02.html' },
  { mmdd: '12-20', year: 1995, title: "B'z TV STYLE IISongless Version", category: 'Other', href: 'other_02.html' },
  { mmdd: '12-20', year: 2006, title: "B'z LIVE-GYM 2006 “MONSTER'S GARAGE”", category: 'Blu-ray/DVD/VIDEO', href: 'movie_09.html' },
  { mmdd: '12-22', year: 2004, title: 'LIVE 2004 ～en～', category: 'Blu-ray/DVD/VIDEO', artist: '稲葉浩志', href: 'inaba_07.html' },
  { mmdd: '12-22', year: 2010, title: "B'z LIVE-GYM Pleasure 2008 -GLORY DAYS-", category: 'Blu-ray/DVD/VIDEO', href: 'movie_13.html' },
  { mmdd: '12-22', year: 2010, title: "B'z LIVE-GYM 2006 “MONSTER'S GARAGE”", category: 'Blu-ray/DVD/VIDEO', href: 'movie_09.html' },
  { mmdd: '12-22', year: 2010, title: "B'z LIVE in なんば 2006 ＆ B'z SHOWCASE 2007 -19- at Zepp Tokyo", category: 'Blu-ray/DVD/VIDEO', href: 'movie_11.html' },
  { mmdd: '12-31', year: 2018, title: 'THE HIT PARADE', category: 'Album', artist: '松本孝弘', href: 'tak_solo_03.html' },
] as const;

export function getReleaseArtist(item: BzReleaseItem): ReleaseArtist {
  return item.artist ?? "B'z";
}

// URLキーやIDなどに使う際に `/` がNGな場合の変換ヘルパー
export function toCategorySlug(category: ReleaseCategory): string {
  return category.replaceAll('/', '-'); // 'Blu-ray-DVD-VIDEO'
}
