// Every text of the app, in both languages (ADR 0004 §3.3). No interface text
// stands anywhere else. The type check refuses a missing key, a missing
// language and a repeated key.

import type { RunOutcome } from "./api/play-answers.ts";
import type { AvatarKey, Language, NicknameKey, Pathway } from "./keys.ts";
import type { BlockType } from "./play/program.ts";

export type Text = Record<Language, string>;

export type ErrorText = "general" | "recoveryFailed" | "rateLimited" | "recoveryBlocked";

// A reading or a run of a level that the server refuses (GR-C4).
export type LevelRefusalText = "levelGone" | "levelLocked" | "levelChanged";

// The drawings made for those refusals. A locked level has the picture of the map.
export type LevelRefusalPictureName = "levelGone" | "levelChanged";

// The mark of the place where the next block goes, and the controls of the editor (GR-E2,
// GR-E3, GR-E5, GR-E10). "Earlier" is higher up in the program, which runs from top to bottom.
export type EditorPictureName =
  | "place"
  | "placeBack"
  | "placeOn"
  | "moveEarlier"
  | "moveLater"
  | "moveIn"
  | "moveOut"
  | "fewer"
  | "more"
  | "remove";

// A tap on the editor that a rule of the level stands against (GR-E9). "noRepeatHere" is
// for a level without nesting and for a third repeat inside two, so it says no depth.
export type EditorRefusalText = "programFull" | "noRepeatHere";

// The controls of a run and of its playback (GR-R1, GR-A5). To go on, the sign "goOn" of the
// group "pictures" serves.
export type PlaybackPictureName = "run" | "pause" | "backToStart" | "skip";

// What stands with a success (GR-S1, GR-S2, GR-S6). For the star that was earned, the sign
// "star" of the group "pictures" serves.
export type ResultPictureName = "success" | "emptyStar" | "nextLevel" | "playAgain";

// What Builder reads with a success (GR-S3).
export type SuccessText = "reachedGoal";

// A run that does not reach the goal ends in one of these (FR-09).
export type FailureOutcome = Exclude<RunOutcome, "reached_goal">;

// The hint of each failure, one set for each pathway (GR-F1, GR-F5). A missing one of the eight
// is a type error, also Explorer's for too many steps, which no Explorer level can cause today.
export type HintName = `${Pathway}_${FailureOutcome}`;

export type ExplanationText =
  "full" | "noStorage" | "newer" | "newerAndNotSaved" | "damaged" | "notSaved" | "notSavedForNewer";

// On the level map.
export type MapText = "locked";

export type SettingsText = "languageNotSaved";

// Around a new recovery code.
export type CodeText = "warning" | "lost" | "notShown" | "maybeUsed";

export type CardText = "notReadable" | "notRemoved" | "removeUnknown" | "removeDeleted";

// Before a player is deleted, and after a try to do it.
export type DeletionText = "question" | "notDeleted" | "notKnown";

export type PictureName =
  | "play"
  | "newPlayer"
  | "home"
  | "back"
  | "settings"
  | "languages"
  | "showCode"
  | "enterCode"
  | "send"
  | "erase"
  | "deletePlayer"
  | "removeCard"
  | "confirm"
  | "tryAgain"
  | "reload"
  | "goOn"
  | "waiting"
  | "later"
  | "full"
  | "noStorage"
  | "notSaved"
  | "damagedData"
  | "notFound"
  | "notRemoved"
  | "notDeleted"
  | "progressLost"
  | "codeNotWorking"
  | "notKnown"
  | "oldCodeEnds"
  | "noCode"
  | "writeDown"
  | "worksOnce"
  | "noLevels"
  | "generalError"
  | "levelSolved"
  | "levelCurrent"
  | "levelLocked"
  | "star"
  | "cue";

// The type is written out, so that a fault is reported here and only here.
type Translations = {
  nicknames: Record<NicknameKey, Text>;
  avatars: Record<AvatarKey, Text>;
  pathways: Record<Pathway, Text>;
  neutral: Record<"nickname" | "avatar", Text>;
  languages: Record<Language, Text>;
  errors: Record<ErrorText, Text>;
  levelRefusals: Record<LevelRefusalText, Text>;
  levelRefusalPictures: Record<LevelRefusalPictureName, Text>;
  previewWords: Record<BlockType, Text>;
  board: Record<"name", Text>;
  blockNames: Record<BlockType, Text>;
  editorPictures: Record<EditorPictureName, Text>;
  editorRefusals: Record<EditorRefusalText, Text>;
  editorRefusalPictures: Record<EditorRefusalText, Text>;
  playbackPictures: Record<PlaybackPictureName, Text>;
  resultPictures: Record<ResultPictureName, Text>;
  successTexts: Record<SuccessText, Text>;
  hintPictures: Record<HintName, Text>;
  hintTexts: Record<FailureOutcome, Text>;
  cards: Record<CardText, Text>;
  deletion: Record<DeletionText, Text>;
  explanations: Record<ExplanationText, Text>;
  map: Record<MapText, Text>;
  settings: Record<SettingsText, Text>;
  codes: Record<CodeText, Text>;
  pictures: Record<PictureName, Text>;
};

export const translations: Translations = {
  nicknames: {
    sunny: { id: "Cerah", en: "Sunny" },
    brave: { id: "Berani", en: "Brave" },
    clever: { id: "Cerdas", en: "Clever" },
    swift: { id: "Gesit", en: "Swift" },
    happy: { id: "Bahagia", en: "Happy" },
    bright: { id: "Cemerlang", en: "Bright" },
    jolly: { id: "Riang", en: "Jolly" },
    curious: { id: "Penasaran", en: "Curious" },
    gentle: { id: "Lembut", en: "Gentle" },
    lucky: { id: "Beruntung", en: "Lucky" },
    speedy: { id: "Kilat", en: "Speedy" },
    sparkly: { id: "Berkilau", en: "Sparkly" },
    calm: { id: "Tenang", en: "Calm" },
    bold: { id: "Tegas", en: "Bold" },
    merry: { id: "Gembira", en: "Merry" },
    cheerful: { id: "Ceria", en: "Cheerful" },
    daring: { id: "Petualang", en: "Daring" },
    friendly: { id: "Ramah", en: "Friendly" },
    playful: { id: "Asyik", en: "Playful" },
    quick: { id: "Cepat", en: "Quick" },
    snappy: { id: "Sigap", en: "Snappy" },
    witty: { id: "Jenaka", en: "Witty" },
    zippy: { id: "Lincah", en: "Zippy" },
    kind: { id: "Baik Hati", en: "Kind" },
    mellow: { id: "Santai", en: "Mellow" },
    noble: { id: "Mulia", en: "Noble" },
    peppy: { id: "Semangat", en: "Peppy" },
    plucky: { id: "Gigih", en: "Plucky" },
    radiant: { id: "Bersinar", en: "Radiant" },
    sturdy: { id: "Kokoh", en: "Sturdy" },
    cosmic: { id: "Kosmik", en: "Cosmic" },
    mighty: { id: "Hebat", en: "Mighty" },
  },
  avatars: {
    fox: { id: "Rubah", en: "Fox" },
    owl: { id: "Burung Hantu", en: "Owl" },
    otter: { id: "Berang-berang", en: "Otter" },
    panda: { id: "Panda", en: "Panda" },
    rabbit: { id: "Kelinci", en: "Rabbit" },
    turtle: { id: "Kura-kura", en: "Turtle" },
    dolphin: { id: "Lumba-lumba", en: "Dolphin" },
    penguin: { id: "Penguin", en: "Penguin" },
    tiger: { id: "Harimau", en: "Tiger" },
    elephant: { id: "Gajah", en: "Elephant" },
    giraffe: { id: "Jerapah", en: "Giraffe" },
    monkey: { id: "Monyet", en: "Monkey" },
    hedgehog: { id: "Landak", en: "Hedgehog" },
    frog: { id: "Katak", en: "Frog" },
    whale: { id: "Paus", en: "Whale" },
    parrot: { id: "Burung Nuri", en: "Parrot" },
  },
  pathways: {
    explorer: { id: "Penjelajah", en: "Explorer" },
    builder: { id: "Pembangun", en: "Builder" },
  },
  // Shown for a nickname or avatar key that this version does not know.
  neutral: {
    nickname: { id: "Pemain", en: "Player" },
    avatar: { id: "Gambar", en: "Picture" },
  },
  // Each language by its own name, so that whoever speaks it finds it. The words are the
  // same in both languages on purpose (WR-L8).
  languages: {
    id: { id: "Bahasa Indonesia", en: "Bahasa Indonesia" },
    en: { id: "English", en: "English" },
  },
  // After a call that did not work. None gives a reason, and none says that a
  // code is wrong or can still be used when that is not known (WR-R8, WR-R9).
  errors: {
    general: {
      id: "Ups, ada yang tidak beres. Kamu bisa mencoba lagi.",
      en: "Oops, something went wrong. You can try again.",
    },
    recoveryFailed: {
      id: "Kode ini tidak berhasil. Periksa kodenya, lalu coba lagi.",
      en: "This code did not work. Check the code and try again.",
    },
    rateLimited: {
      id: "Tunggu sebentar, ya. Nanti kamu bisa mencoba lagi.",
      en: "Please wait a little. Then you can try again.",
    },
    recoveryBlocked: {
      id: "Kode belum bisa diperiksa sekarang. Coba lagi nanti, ya.",
      en: "Codes cannot be checked right now. Please try again later.",
    },
  },
  // They say what happened and no more. None asks for another try, because the same call
  // would be refused again (GR-R4). A group of its own, so that the owner's approval of the
  // group "errors" stays.
  levelRefusals: {
    levelGone: { id: "Level ini sudah tidak ada.", en: "This level is not there any more." },
    levelLocked: { id: "Level ini sekarang terkunci.", en: "This level is locked now." },
    levelChanged: { id: "Level ini sudah berubah.", en: "This level has changed." },
  },
  // What a screen reader says for the pictures made for those refusals. A group of its own,
  // so that the owner's approval of the group "pictures" stays.
  levelRefusalPictures: {
    levelGone: { id: "Level hilang", en: "Missing level" },
    levelChanged: { id: "Level berubah", en: "Changed level" },
  },
  // The words of the code preview. They are code, so each is the same in both languages on
  // purpose (GR-V3).
  previewWords: {
    move: { id: "move", en: "move" },
    turn_left: { id: "turn_left", en: "turn_left" },
    turn_right: { id: "turn_right", en: "turn_right" },
    repeat: { id: "repeat", en: "repeat" },
  },
  // What a screen reader says for the board of a level, one name for all of it. It does not
  // tell where the character stands or which way it goes (GR-B4). A group of its own, so
  // that no approved group waits again.
  board: {
    name: { id: "Papan permainan", en: "Game board" },
  },
  // The name of each block, for a screen reader in both pathways. It is also the short word
  // that Builder sees under the picture, so the two cannot differ (GR-E1). A number can follow
  // the one of a repeat, as in "Ulangi 3".
  blockNames: {
    move: { id: "Maju", en: "Move" },
    turn_left: { id: "Belok kiri", en: "Turn left" },
    turn_right: { id: "Belok kanan", en: "Turn right" },
    repeat: { id: "Ulangi", en: "Repeat" },
  },
  // What a screen reader says for the insertion place and the controls of the editor. A group
  // of its own, so that the owner's approval of the group "pictures" stays.
  editorPictures: {
    place: { id: "Tempat blok berikutnya", en: "Place for the next block" },
    placeBack: { id: "Naikkan tempat", en: "Move the place up" },
    placeOn: { id: "Turunkan tempat", en: "Move the place down" },
    moveEarlier: { id: "Naikkan blok", en: "Move the block up" },
    moveLater: { id: "Turunkan blok", en: "Move the block down" },
    moveIn: { id: "Masukkan ke Ulangi", en: "Put into the repeat" },
    moveOut: { id: "Keluarkan dari Ulangi", en: "Take out of the repeat" },
    fewer: { id: "Kurangi ulangan", en: "Fewer times" },
    more: { id: "Tambah ulangan", en: "More times" },
    remove: { id: "Hapus blok", en: "Remove the block" },
  },
  // What Builder reads beside the counter when a tap is refused. None judges the program.
  editorRefusals: {
    programFull: {
      id: "Bloknya sudah paling banyak, tidak bisa ditambah lagi.",
      en: "No more blocks fit in this level.",
    },
    noRepeatHere: {
      id: "Blok Ulangi tidak bisa masuk ke sini.",
      en: "A Repeat block cannot go in here.",
    },
  },
  // What a screen reader says for the pictures of those refusals.
  editorRefusalPictures: {
    programFull: { id: "Blok sudah penuh", en: "No room for more blocks" },
    noRepeatHere: { id: "Ulangi tidak bisa di sini", en: "No repeat goes here" },
  },
  // What a screen reader says for the controls of a run and of its playback. A group of its
  // own, so that the owner's approval of the group "pictures" stays.
  playbackPictures: {
    run: { id: "Jalankan", en: "Run" },
    pause: { id: "Jeda", en: "Pause" },
    backToStart: { id: "Kembali ke kotak awal", en: "Back to the start square" },
    skip: { id: "Lompat ke akhir", en: "Skip to the end" },
  },
  // What a screen reader says for what stands with a success. The names of the success and of
  // its star are also how the success is announced. None speaks of a star that is lost or was
  // earned before (GR-S3).
  resultPictures: {
    success: { id: "Sampai di tujuan", en: "Reached the goal" },
    emptyStar: { id: "Bintang kosong", en: "Empty star" },
    nextLevel: { id: "Level berikutnya", en: "Next level" },
    playAgain: { id: "Main lagi", en: "Play again" },
  },
  // What Builder reads with a success. It speaks of this run alone, and it is the same with a
  // star, with an empty star and on a level without a star target (GR-S3).
  successTexts: {
    reachedGoal: { id: "Kamu berhasil sampai di tujuan!", en: "You made it to the goal!" },
  },
  // What a screen reader says for the picture of a hint. Explorer hears it, because the failures
  // have no announcement of their own, so it carries what the picture shows. None calls a block,
  // the program or the child wrong. Drafts.
  hintPictures: {
    explorer_hit_wall: { id: "Ada tembok di jalan", en: "A wall is in the way" },
    explorer_left_grid: { id: "Papannya habis di sini", en: "The board ends here" },
    explorer_ended_short: { id: "Tujuan masih di depan", en: "The goal is still ahead" },
    explorer_step_limit: { id: "Jalannya berputar terus", en: "Going round and round" },
    builder_hit_wall: { id: "Tembok di depan", en: "Wall ahead" },
    builder_left_grid: { id: "Tepi papan", en: "Edge of the board" },
    builder_ended_short: { id: "Jalan belum selesai", en: "Way not finished" },
    builder_step_limit: { id: "Program berjalan terus", en: "Program going on and on" },
  },
  // What Builder reads and hears with a failure, one sentence each. The one for a way that ends
  // short speaks of the way that is still missing, the one for too many steps of the whole
  // program. None calls anything wrong. Drafts.
  hintTexts: {
    hit_wall: {
      id: "Ada tembok di depan, jadi coba cari jalan memutar, ya.",
      en: "There is a wall ahead, so try to find a way around it.",
    },
    left_grid: {
      id: "Di depan sudah tepi papan, jadi coba arah yang lain, ya.",
      en: "The board ends there, so try another direction.",
    },
    ended_short: {
      id: "Masih ada jalan yang harus dilalui untuk sampai di tujuan.",
      en: "There is still some way to go to reach the goal.",
    },
    step_limit: {
      id: "Seluruh programmu berjalan terus, tetapi belum sampai di tujuan.",
      en: "Your whole program went on and on without reaching the goal.",
    },
  },
  // On the card of a player, and in the question before a card is taken away. They speak
  // of the card, because that is all that goes, and none of them sounds like a lock
  // (WR-P5, WR-P7, D-24).
  cards: {
    notReadable: { id: "Belum bisa ditampilkan", en: "Cannot be shown right now" },
    notRemoved: {
      id: "Pemain sudah dihapus, tetapi kartunya masih di sini",
      en: "The player is deleted, but the card is still here",
    },
    removeUnknown: {
      id: "Pemain ini tidak ditemukan. Kalau kartunya disingkirkan, kartu ini tidak bisa kembali. Singkirkan kartunya?",
      en: "This player cannot be found. If you take the card away, it cannot come back. Take the card away?",
    },
    removeDeleted: {
      id: "Pemain ini sudah dihapus, tetapi kartunya masih di sini. Kalau kartunya disingkirkan, kartu ini tidak bisa kembali. Singkirkan kartunya?",
      en: "This player is deleted, but the card is still here. If you take the card away, it cannot come back. Take the card away?",
    },
  },
  // Before a player is deleted, and after a try that did not delete it. None of them says
  // that a player is deleted when that is not known (WR-T5, WR-T6).
  deletion: {
    question: {
      id: "Semua kemajuan pemain ini akan hilang dan tidak bisa kembali. Hapus pemain ini?",
      en: "All progress of this player will be lost and cannot come back. Delete this player?",
    },
    notDeleted: {
      id: "Pemain ini belum dihapus. Kamu bisa mencoba lagi.",
      en: "This player is not deleted yet. You can try again.",
    },
    notKnown: {
      id: "Belum tahu apakah pemain ini sudah dihapus. Kamu bisa mencoba lagi.",
      en: "We do not know if this player has been deleted. You can try again.",
    },
  },
  // Why nothing was sent or saved, and what helps. None of them promises that something
  // will work (WR-F2, WR-K3 to WR-K5).
  explanations: {
    full: {
      id: "Semua tempat sudah terisi. Untuk menambah pemain, hapus dulu satu pemain: pilih pemainnya, lalu buka Pengaturan.",
      en: "All places are taken. To add a player, delete one first: pick that player, then open Settings.",
    },
    noStorage: {
      id: "Pemain tidak bisa diingat di sini, jadi belum ada pemain yang ditambahkan. Minta tolong orang dewasa, ya.",
      en: "Players cannot be remembered here, so no player was added. Please ask a grown-up for help.",
    },
    newer: {
      id: "Stepwise sudah diperbarui. Buka lagi halaman ini dulu, ya. Kamu juga bisa melanjutkan di sini.",
      en: "Stepwise has been updated. Please open this page again first. You can also go on here.",
    },
    newerAndNotSaved: {
      id: "Stepwise sudah diperbarui, dan ada pemain yang belum tersimpan. Lanjutkan di sini untuk menyimpannya.",
      en: "Stepwise has been updated, and a player is not saved yet. Go on here to save it.",
    },
    damaged: {
      id: "Ada pemain yang tidak terbaca, jadi mungkin tidak muncul di sini. Minta tolong orang dewasa, ya.",
      en: "Some players cannot be read, so they may be missing here. Please ask a grown-up for help.",
    },
    notSaved: {
      id: "Pemain ini belum tersimpan. Kamu tetap bisa main, tetapi pemain ini hilang kalau halaman ini ditutup. Coba simpan lagi, ya.",
      en: "This player is not saved yet. You can still play, but the player is gone when this page is closed. Please try to save it again.",
    },
    notSavedForNewer: {
      id: "Pemain ini belum tersimpan, karena Stepwise sudah diperbarui. Pemain ini hilang kalau halaman ini ditutup. Lanjutkan untuk menyimpannya.",
      en: "This player is not saved yet, because Stepwise has been updated. The player is gone when this page is closed. Go on to save it.",
    },
  },
  // The answer to a tap on a locked level. It promises nothing and tells no rule, because
  // only the server knows what opens a level (WR-M6, INV-1).
  map: {
    locked: {
      id: "Level ini masih terkunci. Mainkan dulu level yang terbuka, ya.",
      en: "This level is still locked. Play an open level first.",
    },
  },
  // In the settings of a player. The language stays on the screen, and only that is not
  // saved with the player. The text says "language", so that the player does not seem to be
  // lost (WR-L6).
  settings: {
    languageNotSaved: {
      id: "Pilihan bahasa belum tersimpan. Kamu bisa mencoba lagi.",
      en: "The language is not saved yet. You can try again.",
    },
  },
  // Before and after a new code. The old one ends when the server makes the new one, not when
  // that is shown. So after a lost answer nothing here says that no code was made, only what
  // is known (WR-T2, WR-T4). They speak of codes alone, so that no player seems to be lost.
  codes: {
    warning: {
      id: "Kalau kode baru dibuat, kode lama tidak berlaku lagi. Buat kode baru?",
      en: "When a new code is made, the old code stops working. Make a new code?",
    },
    lost: {
      id: "Kode tidak bisa ditampilkan. Kode lama mungkin tidak berlaku lagi. Kamu bisa membuat kode baru.",
      en: "No code can be shown. The old code may no longer work. You can make a new one.",
    },
    notShown: {
      id: "Kode baru sudah dibuat, tetapi tidak sempat ditampilkan. Kode lama tidak berlaku lagi. Kamu bisa membuat kode lain.",
      en: "A new code was made, but it was not shown. The old code no longer works. You can make another one.",
    },
    // After a lost answer to the sending of a code (WR-R9).
    maybeUsed: {
      id: "Belum tahu apakah kode ini sudah terpakai. Kamu boleh mengirimnya lagi. Kode baru juga bisa dibuat di perangkat yang pertama.",
      en: "We do not know if this code has been used. You can send it again. You can also make a new code on your first device.",
    },
  },
  // What a screen reader says for a picture. A picture of an action has its name, and
  // one of a message says the message in short. An avatar, a pathway and the neutral
  // picture have their words above.
  pictures: {
    // Actions.
    play: { id: "Main", en: "Play" },
    newPlayer: { id: "Pemain baru", en: "New player" },
    home: { id: "Ke halaman awal", en: "Go to the start" },
    back: { id: "Kembali", en: "Back" },
    settings: { id: "Pengaturan", en: "Settings" },
    languages: { id: "Bahasa", en: "Language" },
    showCode: { id: "Tampilkan kode", en: "Show a code" },
    enterCode: { id: "Masukkan kode", en: "Enter a code" },
    send: { id: "Kirim", en: "Send" },
    erase: { id: "Hapus yang terakhir", en: "Erase the last one" },
    deletePlayer: { id: "Hapus pemain", en: "Delete player" },
    removeCard: { id: "Singkirkan kartu", en: "Take the card away" },
    confirm: { id: "Ya", en: "Yes" },
    tryAgain: { id: "Coba lagi", en: "Try again" },
    reload: { id: "Buka lagi halaman ini", en: "Open this page again" },
    goOn: { id: "Lanjutkan", en: "Go on" },
    // Messages.
    waiting: { id: "Tunggu sebentar", en: "One moment" },
    later: { id: "Coba lagi nanti", en: "Try again later" },
    full: { id: "Semua tempat sudah terisi", en: "All places are taken" },
    noStorage: { id: "Pemain tidak bisa diingat di sini", en: "Players cannot be remembered here" },
    notSaved: { id: "Belum tersimpan", en: "Not saved yet" },
    damagedData: { id: "Ada pemain yang tidak terbaca", en: "Some players cannot be read" },
    notFound: { id: "Pemain tidak ditemukan", en: "Player not found" },
    notRemoved: { id: "Kartu belum bisa disingkirkan", en: "The card could not be taken away yet" },
    notDeleted: { id: "Pemain belum dihapus", en: "Player not deleted yet" },
    progressLost: { id: "Semua kemajuan akan hilang", en: "All progress will be lost" },
    codeNotWorking: { id: "Kode tidak berhasil", en: "The code did not work" },
    notKnown: { id: "Belum diketahui", en: "Not known" },
    oldCodeEnds: { id: "Kode lama tidak berlaku lagi", en: "The old code stops working" },
    noCode: { id: "Kode tidak bisa ditampilkan", en: "No code can be shown" },
    writeDown: { id: "Tulis kodenya", en: "Write the code down" },
    worksOnce: { id: "Hanya bisa dipakai satu kali", en: "Works only once" },
    noLevels: { id: "Belum ada level", en: "No levels yet" },
    generalError: { id: "Ada yang tidak beres", en: "Something went wrong" },
    // The level map.
    levelSolved: { id: "Level selesai", en: "Solved level" },
    levelCurrent: { id: "Level terbuka", en: "Open level" },
    levelLocked: { id: "Level terkunci", en: "Locked level" },
    star: { id: "Bintang", en: "Star" },
    // The second sign of a profile (WR-P2). Its number follows the word.
    cue: { id: "Tanda", en: "Sign" },
  },
};
