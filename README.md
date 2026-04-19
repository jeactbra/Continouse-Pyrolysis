# Reator de Pirólise Contínua — Sistema de Monitoramento

Sistema embarcado para monitoramento e registro de dados de um reator de pirólise contínua tipo Auger. Roda em um ESP32 e serve uma interface web via WiFi, sem necessidade de roteador ou internet.

---

## Hardware

| Componente | Detalhe |
|---|---|
| Microcontrolador | ESP32 DoIt DevKit V1 |
| Sensores de temperatura | 4× MAX6675 (termopar tipo K, interface SPI) |
| Armazenamento | SPIFFS (memória flash interna do ESP32) |

### Pinagem SPI

| Pino | GPIO |
|---|---|
| SCK | 18 |
| MISO | 19 |
| MOSI | 23 |
| CS — TC1 | 5 |
| CS — TC2 | 17 |
| CS — TC3 | 16 |
| CS — TC4 | 4 |

---

## Conectividade

O ESP32 cria um **ponto de acesso WiFi** próprio:

| Campo | Valor |
|---|---|
| SSID | `Reator_Pirolise` |
| Senha | `12345678` |
| IP | `192.168.4.1` |

Conecte o computador ou celular a essa rede e acesse `192.168.4.1` no navegador.

---

## API REST

| Rota | Método | Descrição |
|---|---|---|
| `/` | GET | Página principal (index.html) |
| `/api/status` | GET | JSON com estado da coleta, uptime e temperaturas T1–T4 |
| `/api/start` | POST | Inicia coleta; recebe JSON com metadados do experimento |
| `/api/stop` | POST | Para a coleta e fecha o arquivo CSV |
| `/api/fileinfo` | GET | JSON com existência e tamanho do arquivo CSV salvo |
| `/api/history` | GET | Últimas 600 linhas do CSV para reconstrução do gráfico |
| `/download` | GET | Download do arquivo CSV como anexo |

### Exemplo — body de `/api/start`

```json
{
  "nome": "Pirólise-001",
  "operador": "Jean",
  "temp_alvo": 500.0,
  "obs": "teste inicial"
}
```

---

## Formato do CSV

```
# Experimento;Pirólise-001
# Operador;Jean
# Temp. alvo;500.0 C
# Observacoes;teste inicial
tempo_s;T1;T2;T3;T4
0;450;471;488;465
1;451;470;489;466
...
```

- Frequência de amostragem: **1 Hz**
- Sensor desconectado: registrado como `NaN`
- Arquivo salvo: `/experimento.csv` no SPIFFS
- Cada nova coleta **sobrescreve** o arquivo anterior — faça o download antes de iniciar um novo experimento

### Estimativa de capacidade

| Duração | Tamanho aprox. |
|---|---|
| 1 hora | ~180 KB |
| 3 horas | ~540 KB |
| 5 horas | ~900 KB |

O SPIFFS disponível é de aproximadamente 1 MB após firmware e arquivos web.

---

## Interface Web

### Fluxo de uso

1. Conecte ao WiFi `Reator_Pirolise`
2. Abra `192.168.4.1` no navegador
3. Preencha os dados do experimento (nome, operador, temperatura alvo, observações)
4. Clique em **Salvar experimento** → confirme no popup → a coleta inicia automaticamente
5. Os campos ficam bloqueados enquanto a coleta está ativa
6. Para parar: use o toggle **Coleta de dados** → confirme no popup
7. O arquivo fica disponível para download no seletor no topo da página

### Funcionalidades

- **Timer de uptime** — mostra há quanto tempo o ESP32 está ligado (sincronizado com o hardware, não com a abertura da página)
- **Diagrama SVG do reator** — exibe T1–T4 diretamente sobre o esquemático
- **Badges de leitura** — temperatura (laranja/vermelho), corrente e RPM (azul)
- **Gráfico de temperatura** — Canvas HTML5, janela deslizante dos últimos 10 minutos, 4 sensores com cores distintas
- **Histórico persistente** — ao abrir a página, o gráfico é preenchido com os dados reais do CSV (não começa do zero)
- **Sincronização multi-dispositivo** — se a coleta for iniciada em um dispositivo, os demais bloqueiam automaticamente em até 1 segundo

---

## Estrutura do Projeto

```
Continouse-Pyrolysis/
├── src/
│   ├── main.cpp              # Firmware principal (WiFi, servidor, coleta)
│   ├── max6675_array.h       # Header do driver MAX6675
│   └── max6675_array.cpp     # Implementação do driver (leitura SPI)
├── data/                     # Arquivos gravados no SPIFFS
│   ├── index.html            # Dashboard principal
│   ├── app.js                # Lógica da interface (fetch, gráfico, modal)
│   ├── style.css             # Estilo (tema escuro)
│   └── reator.svg            # Diagrama do reator (referência, inline no HTML)
└── platformio.ini            # Configuração do projeto PlatformIO
```

---

## Dependências

```ini
lib_deps =
    adafruit/MAX6675 library
    greiman/SdFat@^2.2.2
    ESP Async WebServer
    AsyncTCP
    ArduinoJson
```

> As bibliotecas AsyncTCP, ESPAsyncWebServer e ArduinoJson são resolvidas automaticamente pelo LDF do PlatformIO.

---

## Build e Upload

```bash
# Compilar e gravar firmware
pio run --target upload

# Gravar arquivos web no SPIFFS
pio run --target buildfs
pio run --target uploadfs
```

> Feche o Serial Monitor antes do upload para liberar a porta COM.

Após atualizar arquivos em `/data`, sempre faça o **Upload Filesystem Image** para que as mudanças reflitam no dispositivo. Os arquivos são servidos com `Cache-Control: no-store` para garantir que os navegadores não usem versões antigas em cache.
