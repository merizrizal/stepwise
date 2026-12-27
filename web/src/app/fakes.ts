// A replaced client whose answers come when a test says so. Only tests import this file.

import type { ApiClient } from "../api/client.ts";

export type CallName = keyof ApiClient;
type Answer<Name extends CallName> = Awaited<ReturnType<ApiClient[Name]>>;

interface SentCall {
  readonly name: CallName;
  // What the caller gave, without the signal.
  readonly given: readonly unknown[];
  readonly answer: (outcome: Answer<CallName>) => void;
  answered: boolean;
}

// Like the real client it never rejects, sends nothing for a signal that has ended, and
// gives "lost" when the signal ends during the call.
export class FakeClient {
  readonly calls: SentCall[] = [];
  // Is told about every call when it is sent.
  watch: (name: CallName) => void = () => {};
  readonly client: ApiClient = {
    createProfile: (...given) => this.#send("createProfile", given),
    recoverProfile: (...given) => this.#send("recoverProfile", given),
    readProfile: (...given) => this.#send("readProfile", given),
    saveLanguage: (...given) => this.#send("saveLanguage", given),
    makeNewCode: (...given) => this.#send("makeNewCode", given),
    deleteProfile: (...given) => this.#send("deleteProfile", given),
    readLevels: (...given) => this.#send("readLevels", given),
    readLevel: (...given) => this.#send("readLevel", given),
    runProgram: (...given) => this.#send("runProgram", given),
    checkHealth: (...given) => this.#send("checkHealth", given),
  };

  names(): CallName[] {
    return this.calls.map(({ name }) => name);
  }

  // Answers the oldest call of this name that has no answer yet.
  answer<Name extends CallName>(name: Name, outcome: Answer<Name>): void {
    const call = this.calls.find((one) => one.name === name && !one.answered);
    if (call === undefined) {
      throw new Error(`no ${name} waits for an answer`);
    }
    call.answer(outcome);
  }

  #send<Name extends CallName>(name: Name, all: readonly unknown[]): Promise<Answer<Name>> {
    const ending = all.find((one) => one instanceof AbortSignal);
    if (ending?.aborted) {
      return Promise.resolve({ kind: "lost" } as Answer<Name>);
    }
    return new Promise((resolve) => {
      const call: SentCall = {
        name,
        given: all.filter((one) => one !== undefined && one !== ending),
        answered: false,
        answer(outcome) {
          call.answered = true;
          resolve(outcome as Answer<Name>);
        },
      };
      this.calls.push(call);
      ending?.addEventListener("abort", () => call.answer({ kind: "lost" }));
      this.watch(name);
    });
  }
}
