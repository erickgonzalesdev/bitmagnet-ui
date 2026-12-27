export type CommandValue = {
  name: string;
  desc: string;
};

export type Command = {
  name: string;
  desc: string;
  aliases?: string[];
  values?: CommandValue[];
};

export function commandText(query: string): string {
  return query.replace(/^:/, "");
}

export function commandHead(query: string): string {
  return commandText(query).trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

export function argumentText(query: string): string | null {
  const text = commandText(query);
  if (!/\s/.test(text)) return null;
  return text.replace(/^\s*\S+\s+/, "");
}

export function prefixCommand(commands: Command[], query: string): Command | undefined {
  if (argumentText(query) === null) return undefined;
  const head = commandHead(query);
  if (!head) return undefined;
  return commands.find(
    (command) =>
      Boolean(command.values?.length) &&
      (command.name === head || command.aliases?.some((alias) => alias === head)),
  );
}

export function matchCommand(commands: Command[], query: string, limit = 12): Command[] {
  const prefix = prefixCommand(commands, query);
  if (prefix?.values) {
    const typed = (argumentText(query) ?? "").trim().toLowerCase();
    const values = typed
      ? prefix.values.filter((value) => value.name.toLowerCase().startsWith(typed))
      : prefix.values;
    return values.map((value) => ({ name: value.name, desc: value.desc }));
  }
  const head = commandHead(query);
  if (!head) return limit > 0 ? commands.slice(0, limit) : commands;
  const exact = commands.filter(
    (command) => command.name === head || command.aliases?.includes(head),
  );
  const partial = commands.filter(
    (command) =>
      !exact.includes(command) &&
      (command.name.startsWith(head) ||
        command.aliases?.some((alias) => alias.startsWith(head))),
  );
  const matched = [...exact, ...partial];
  return limit > 0 ? matched.slice(0, limit) : matched;
}

export function completionLine(commands: Command[], query: string, hit: Command): string {
  const prefix = prefixCommand(commands, query);
  return prefix ? `${prefix.name} ${hit.name}` : hit.name;
}

export function commandToRun(
  commands: Command[],
  query: string,
  matches: Command[],
  completion: number,
  valueChosen = false,
): string {
  const typed = query.trim().replace(/^:/, "");
  const prefix = prefixCommand(commands, query);
  if (prefix) {
    const hit = matches[completion];
    const typedValue = (argumentText(query) ?? "").trim();
    if (hit && (typedValue || valueChosen)) return `${prefix.name} ${hit.name}`;
    return typed;
  }
  if (!typed) return "";
  const hit = matches[completion];
  if (!hit) return typed;
  const rest = typed.split(/\s+/).slice(1).join(" ");
  return rest ? `${hit.name} ${rest}` : hit.name;
}
