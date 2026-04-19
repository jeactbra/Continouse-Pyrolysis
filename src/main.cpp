#include <Arduino.h>
#include <SPI.h>
#include <WiFi.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include <SPIFFS.h>
#include <ArduinoJson.h>

#include "max6675_array.h"

/* =========================
   PINOS SPI / SENSORES
========================= */
#define PIN_SCK   18
#define PIN_MISO  19
#define PIN_MOSI  23

#define N_SENSORS 4
const uint8_t cs_pins[N_SENSORS] = {5, 17, 16, 4};

MAX6675_Array tc(PIN_SCK, PIN_MISO, cs_pins, N_SENSORS);

/* =========================
   CONFIG WIFI (AP)
========================= */
const char* ssid     = "Reator_Pirolise";
const char* password = "12345678";

/* =========================
   SERVIDOR
========================= */
AsyncWebServer server(80);

/* =========================
   ESTADO DO SISTEMA
========================= */
bool      coletaAtiva = false;
unsigned long startMillis = 0;
fs::File  logFile;

int T[N_SENSORS] = {-1000, -1000, -1000, -1000};

/* =========================
   SETUP
========================= */
void setup() {
  Serial.begin(115200);

  /* ---- SPI + MAX6675 ---- */
  SPI.begin(PIN_SCK, PIN_MISO, PIN_MOSI);
  tc.begin();
  Serial.println("MAX6675 inicializado");

  /* ---- SPIFFS ---- */
  if (!SPIFFS.begin(true)) {
    Serial.println("Erro ao montar SPIFFS");
    return;
  }

  /* ---- WiFi AP ---- */
  WiFi.softAP(ssid, password);
  WiFi.setSleep(false);
  WiFi.softAPConfig(
    IPAddress(192,168,4,1),
    IPAddress(192,168,4,1),
    IPAddress(255,255,255,0)
  );
  Serial.print("IP: ");
  Serial.println(WiFi.softAPIP());

  /* =========================
     ROTAS
  ========================= */

  /* ---- Página principal ---- */
  server.on("/", HTTP_GET, [](AsyncWebServerRequest *request){
    AsyncWebServerResponse *response =
        request->beginResponse(SPIFFS, "/index.html", "text/html; charset=utf-8");
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
  });

  /* ---- Arquivos estáticos ---- */
  server.serveStatic("/style.css",  SPIFFS, "/style.css") .setCacheControl("no-store");
  server.serveStatic("/app.js",     SPIFFS, "/app.js")    .setCacheControl("no-store");
  server.serveStatic("/reator.svg", SPIFFS, "/reator.svg").setCacheControl("no-store");

  /* =========================
     API
  ========================= */

  /* ---- Status ---- */
  server.on("/api/status", HTTP_GET, [](AsyncWebServerRequest *request){
    JsonDocument doc;
    doc["coleta"]  = coletaAtiva;
    doc["uptime"]  = millis() / 1000;

    for (uint8_t i = 0; i < N_SENSORS; i++) {
      String key = "T" + String(i + 1);
      if (T[i] == -1000) doc[key] = nullptr;
      else               doc[key] = T[i];
    }

    doc["CR1_I"]   = nullptr;
    doc["CR1_RPM"] = nullptr;
    doc["CR2_I"]   = nullptr;
    doc["CR2_RPM"] = nullptr;

    String out;
    serializeJson(doc, out);
    request->send(200, "application/json", out);
  });

  /* ---- Info do arquivo salvo ---- */
  server.on("/api/fileinfo", HTTP_GET, [](AsyncWebServerRequest *request){
    JsonDocument doc;
    bool exists = SPIFFS.exists("/experimento.csv");
    doc["exists"] = exists;
    if (exists) {
      fs::File f = SPIFFS.open("/experimento.csv", FILE_READ);
      doc["size"] = f.size();
      f.close();
    }
    String out;
    serializeJson(doc, out);
    request->send(200, "application/json", out);
  });

  /* ---- Start coleta (recebe metadados no body JSON) ---- */
  server.on(
    "/api/start",
    HTTP_POST,
    [](AsyncWebServerRequest *request){},
    NULL,
    [](AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t, size_t){
      JsonDocument doc;
      if (deserializeJson(doc, data, len)) {
        request->send(400, "text/plain", "JSON inválido");
        return;
      }

      const char* nome     = doc["nome"]     | "sem_nome";
      const char* operador = doc["operador"] | "sem_operador";
      float       tempAlvo = doc["temp_alvo"] | 0.0f;
      const char* obs      = doc["obs"]      | "";

      // Sobrescreve arquivo anterior
      if (logFile) logFile.close();
      logFile = SPIFFS.open("/experimento.csv", FILE_WRITE);
      if (!logFile) {
        request->send(500, "text/plain", "Erro ao criar arquivo");
        return;
      }

      // Cabeçalho com metadados
      logFile.println("# Experimento;" + String(nome));
      logFile.println("# Operador;"    + String(operador));
      logFile.println("# Temp. alvo;"  + String(tempAlvo, 1) + " C");
      logFile.println("# Observacoes;" + String(obs));
      logFile.println("tempo_s;T1;T2;T3;T4");
      logFile.flush();

      coletaAtiva = true;
      startMillis = millis();

      Serial.println("=== COLETA INICIADA ===");
      request->send(200, "text/plain", "OK");
    }
  );

  /* ---- Stop coleta ---- */
  server.on("/api/stop", HTTP_POST, [](AsyncWebServerRequest *request){
    coletaAtiva = false;
    if (logFile) {
      logFile.close();
      Serial.println("=== COLETA PARADA ===");
    }
    request->send(200, "text/plain", "OK");
  });

  /* ---- Histórico para o gráfico (últimas 600 linhas de dados) ---- */
  server.on("/api/history", HTTP_GET, [](AsyncWebServerRequest *request){
    if (!SPIFFS.exists("/experimento.csv")) {
      request->send(200, "text/plain", "");
      return;
    }

    fs::File f = SPIFFS.open("/experimento.csv", FILE_READ);
    if (!f) { request->send(500, "text/plain", "Erro"); return; }

    // Busca aproximadamente as últimas 600 linhas (~35 bytes cada)
    size_t fsize = f.size();
    size_t seekPos = (fsize > 600 * 35) ? fsize - 600 * 35 : 0;
    if (seekPos > 0) {
      f.seek(seekPos);
      while (f.available() && f.read() != '\n'); // alinha no próximo \n
    }

    String out = "";
    while (f.available()) {
      String line = f.readStringUntil('\n');
      line.trim();
      if (line.length() == 0)         continue;
      if (line.startsWith("#"))        continue;
      if (line.startsWith("tempo_s")) continue;
      out += line + "\n";
    }
    f.close();

    request->send(200, "text/plain", out);
  });

  /* ---- Download do CSV ---- */
  server.on("/download", HTTP_GET, [](AsyncWebServerRequest *request){
    if (!SPIFFS.exists("/experimento.csv")) {
      request->send(404, "text/plain", "Nenhum arquivo salvo");
      return;
    }
    AsyncWebServerResponse *response =
        request->beginResponse(SPIFFS, "/experimento.csv", "text/csv");
    response->addHeader("Content-Disposition",
                        "attachment; filename=\"experimento.csv\"");
    request->send(response);
  });

  server.begin();
}

/* =========================
   LOOP
========================= */
void loop() {
  static unsigned long lastRead = 0;
  if (millis() - lastRead >= 1000) {
    lastRead = millis();

    for (uint8_t i = 0; i < N_SENSORS; i++) {
      T[i] = tc.readCelsius(i);
    }

    // Log serial
    for (uint8_t i = 0; i < N_SENSORS; i++) {
      Serial.print("T"); Serial.print(i + 1); Serial.print(": ");
      if (T[i] == -1000) Serial.print("ERRO");
      else { Serial.print(T[i]); Serial.print(" C"); }
      Serial.print("  ");
    }
    Serial.println();

    // Grava no CSV se coleta ativa
    if (coletaAtiva && logFile) {
      unsigned long elapsed = (millis() - startMillis) / 1000;
      logFile.print(elapsed);
      for (uint8_t i = 0; i < N_SENSORS; i++) {
        logFile.print(";");
        if (T[i] == -1000) logFile.print("NaN");
        else                logFile.print(T[i]);
      }
      logFile.println();
      logFile.flush();
    }
  }
}
