#ifndef MAX6675_ARRAY_H
#define MAX6675_ARRAY_H

#include <Arduino.h>
#include <SPI.h>

class MAX6675_Array {
public:
    MAX6675_Array(uint8_t sck, uint8_t miso, const uint8_t* cs_pins, uint8_t n_sensors);
    void begin();
    int readCelsius(uint8_t index);
    bool isConnected(uint8_t index);

private:
    uint8_t _sck;
    uint8_t _miso;
    const uint8_t* _cs;
    uint8_t _n;
};

#endif
