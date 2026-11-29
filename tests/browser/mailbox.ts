import { createServer } from "node:net";

export function testMailbox() {
  const messages = new Map<string, string>();
  const server = createServer((socket) => {
    socket.setEncoding("utf8");
    socket.on("error", () => socket.destroy());
    socket.write("220 localhost ESMTP fixture\r\n");
    let buffer = "",
      recipient = "",
      parts: string[] = [],
      reading = false;
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      for (
        let end = buffer.indexOf("\n");
        end >= 0;
        end = buffer.indexOf("\n")
      ) {
        const line = buffer.slice(0, end).replace(/\r$/, "");
        buffer = buffer.slice(end + 1);
        if (reading) {
          if (line !== ".") {
            parts.push(line);
            continue;
          }
          reading = false;
          const body = parts
            .join("\n")
            .replace(/=\n/g, "")
            .replace(/=([\da-f]{2})/gi, (_, v: string) =>
              String.fromCharCode(parseInt(v, 16)),
            )
            .replace(/&amp;/g, "&");
          const link = body.match(
            /http:\/\/127\.0\.0\.1:\d+\/api\/auth\/callback\/email\?[^\s"'<>]+/,
          )?.[0];
          if (link) messages.set(recipient, link);
          socket.write("250 queued locally\r\n");
          continue;
        }
        const cmd = line.split(" ", 1)[0].toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO")
          socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
        else if (cmd === "AUTH") socket.write("235 authenticated\r\n");
        else if (cmd === "RCPT") {
          recipient = (line.match(/<([^>]+)>/)?.[1] ?? "").toLowerCase();
          socket.write("250 OK\r\n");
        } else if (cmd === "DATA") {
          parts = [];
          reading = true;
          socket.write("354 send message\r\n");
        } else if (cmd === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 OK\r\n");
      }
    });
  });
  return {
    start: () =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(3383, "127.0.0.1", resolve);
      }),
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
    link: (email: string) => messages.get(email),
  };
}
