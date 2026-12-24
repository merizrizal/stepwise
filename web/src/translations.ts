// Every text of the app, in both languages (ADR 0004 §3.3). No interface text
// stands anywhere else. The type check refuses a missing key, a missing
// language and a repeated key.

import type { AvatarKey, Language, NicknameKey, Pathway } from "./keys.ts";

export type Text = Record<Language, string>;

export type ErrorText = "general" | "recoveryFailed" | "rateLimited" | "recoveryBlocked";

// The type is written out, so that a fault is reported here and only here.
type Translations = {
  nicknames: Record<NicknameKey, Text>;
  avatars: Record<AvatarKey, Text>;
  pathways: Record<Pathway, Text>;
  neutral: Record<"nickname" | "avatar", Text>;
  errors: Record<ErrorText, Text>;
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
};
