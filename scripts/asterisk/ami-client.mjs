import net from "node:net";

import { encodeAmiAction, takeAmiMessages } from "./ami-protocol.mjs";

export class AmiClient {
  constructor(config, log = console.log, onEvent = undefined) {
    this.config = config;
    this.log = log;
    this.onEvent = onEvent ?? (() => {});
    this.socket = undefined;
    this.listInterval = undefined;
    this.actionSequence = 0;
    this.reconnectAttempt = 0;
    this.stopping = false;
    this.lifecycleEvents = new Set();
    this.stopResolver = undefined;
    this.stopPromise = new Promise((resolve) => {
      this.stopResolver = resolve;
    });
  }

  timestamped(message, details) {
    const timestamp = new Date().toISOString();
    const output = `[${timestamp}] ${message}`;
    if (details === undefined) this.log(output);
    else this.log(output, details);
  }

  nextActionId(prefix) {
    this.actionSequence += 1;
    return `factel-${prefix}-${Date.now()}-${this.actionSequence}`;
  }

  sendAction(headers) {
    if (!this.socket || this.socket.destroyed) return;
    this.socket.write(encodeAmiAction(headers));
  }

  reportLifecycleEvent(message) {
    const uniqueId = message.Uniqueid ?? message.Linkedid ?? "sin-uniqueid";
    let type;
    let summary;

    switch (message.Event) {
      case "Newchannel":
        type = "inicio";
        summary = `INICIO llamada ${uniqueId}: ${message.Channel ?? "canal desconocido"}`;
        break;
      case "DialBegin":
        type = "marcado";
        summary = `MARCADO ${uniqueId}: ${message.Channel ?? ""} -> ${message.DestChannel ?? message.Exten ?? "destino desconocido"}`;
        break;
      case "BridgeEnter":
        type = "contestada";
        summary = `CONTESTADA ${uniqueId}: ${message.Channel ?? "canal desconocido"}`;
        break;
      case "DialEnd":
        if (message.DialStatus !== "ANSWER") return;
        type = "contestada";
        summary = `CONTESTADA ${uniqueId}: DialStatus=ANSWER`;
        break;
      case "Hangup":
        type = "fin";
        summary = `FIN llamada ${uniqueId}: causa=${message.Cause ?? "desconocida"}`;
        break;
      default:
        return;
    }

    const eventKey = `${uniqueId}:${type}`;
    if (this.lifecycleEvents.has(eventKey)) return;
    this.lifecycleEvents.add(eventKey);
    this.timestamped(summary);

    if (type === "fin") {
      for (const key of this.lifecycleEvents) {
        if (key.startsWith(`${uniqueId}:`)) this.lifecycleEvents.delete(key);
      }
    }
  }

  handleMessage(message) {
    if (!message.Event && message.Response) {
      this.timestamped(
        `AMI respuesta: ${message.Response}${message.Message ? ` - ${message.Message}` : ""}`,
      );

      if (message.ActionID?.startsWith("factel-channels-")) {
        this.timestamped("Acción CoreShowChannels enviada correctamente.");
      }
      return;
    }

    if (!message.Event) return;

    if (message.Event === "CoreShowChannelsComplete") {
      this.timestamped(`Canales activos listados: ${message.ListItems ?? "0"}`);
    }

    this.reportLifecycleEvent(message);
    this.onEvent(message);
    this.timestamped(`AMI evento ${message.Event}`, message);
  }

  requestActiveChannels() {
    const actionId = this.nextActionId("channels");
    this.sendAction({ Action: "CoreShowChannels", ActionID: actionId });
    this.timestamped(`Solicitando canales activos (${actionId}).`);
  }

  wait(milliseconds) {
    return Promise.race([
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
      this.stopPromise,
    ]);
  }

  runSession() {
    return new Promise((resolve, reject) => {
      let buffer = "";
      let authenticated = false;
      let settled = false;
      let connectTimer;

      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        clearInterval(this.listInterval);
        this.listInterval = undefined;
        if (error) reject(error);
        else resolve();
      };

      this.socket = net.createConnection({ host: this.config.host, port: this.config.port });
      connectTimer = setTimeout(() => {
        this.socket.destroy(
          new Error(`timeout conectando a ${this.config.host}:${this.config.port}`),
        );
      }, this.config.connectTimeoutMs);

      this.socket.setEncoding("utf8");

      this.socket.on("connect", () => {
        clearTimeout(connectTimer);
        this.timestamped(
          `TCP conectado a ${this.config.host}:${this.config.port}; enviando login AMI.`,
        );
        this.sendAction({
          Action: "Login",
          ActionID: this.nextActionId("login"),
          Username: this.config.username,
          Secret: this.config.secret,
          Events: "on",
        });
      });

      this.socket.on("data", (chunk) => {
        buffer += chunk;
        const result = takeAmiMessages(buffer);
        buffer = result.remaining;

        for (const message of result.messages) {
          if (!authenticated && message.Response) {
            if (message.Response !== "Success") {
              finish(new Error(`login AMI rechazado: ${message.Message ?? message.Response}`));
              this.socket.destroy();
              return;
            }

            authenticated = true;
            this.reconnectAttempt = 0;
            this.timestamped("Login AMI correcto. Escuchando eventos en tiempo real.");
            this.requestActiveChannels();

            if (this.config.listIntervalMs > 0) {
              this.listInterval = setInterval(
                () => this.requestActiveChannels(),
                this.config.listIntervalMs,
              );
            }
          }

          this.handleMessage(message);
        }
      });

      this.socket.on("error", (error) => {
        if (!settled) finish(error);
        else this.timestamped(`Error AMI: ${error.message}`);
      });

      this.socket.on("close", () => {
        this.timestamped("Conexión AMI cerrada.");
        finish();
      });
    });
  }

  async start() {
    this.timestamped(`Iniciando cliente AMI para ${this.config.host}:${this.config.port}.`);

    while (!this.stopping) {
      try {
        await this.runSession();
      } catch (error) {
        this.timestamped(`Conexión AMI fallida: ${error.message}`);
      }

      if (this.stopping) break;

      const delay = Math.min(1000 * 2 ** this.reconnectAttempt, this.config.reconnectMaxMs);
      this.reconnectAttempt += 1;
      this.timestamped(`Reintentando conexión AMI en ${delay} ms.`);
      await this.wait(delay);
    }
  }

  stop() {
    if (this.stopping) return;
    this.stopping = true;
    clearInterval(this.listInterval);
    this.stopResolver?.();
    this.timestamped("Cerrando cliente AMI.");
    this.socket?.end();
  }
}
