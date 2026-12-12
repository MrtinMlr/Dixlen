export function validUsername(username: unknown): username is string {
  return typeof username === "string" && /^[a-z0-9_]{3,24}$/.test(username);
}

export function validPassword(password: unknown): password is string {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

export function validDisplayName(name: unknown): name is string {
  return typeof name === "string" && name.trim().length >= 1 && name.trim().length <= 50;
}

export function validMessageBody(body: unknown): body is string {
  return typeof body === "string" && body.trim().length >= 1 && body.length <= 4000;
}

export function validClientId(id: unknown): id is string {
  return typeof id === "string" && id.length >= 8 && id.length <= 64;
}

export function validBio(bio: unknown): bio is string {
  return typeof bio === "string" && bio.trim().length <= 280;
}

export function validTitle(title: unknown): title is string {
  return typeof title === "string" && title.trim().length >= 1 && title.trim().length <= 80;
}

export function validEmoji(emoji: unknown): emoji is string {
  return typeof emoji === "string" && emoji.length >= 1 && emoji.length <= 32 && !/\s/.test(emoji);
}
