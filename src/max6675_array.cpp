#include "max6675_array.h"

MAX6675_Array::MAX6675_Array(uint8_t sck, uint8_t miso,
                             const uint8_t* cs_pins, uint8_t n_sensors)
    : _sck(sck), _miso(miso), _cs(cs_pins), _n(n_sensors) {}

void MAX6675_Array::begin() {
    SPI.begin(_sck, _miso, -1);

    for (uint8_t i = 0; i < _n; i++) {
        pinMode(_cs[i], OUTPUT);
        digitalWrite(_cs[i], HIGH);
    }
}

bool MAX6675_Array::isConnected(uint8_t index) {
    digitalWrite(_cs[index], LOW);
    delayMicroseconds(5);
    uint16_t v = SPI.transfer16(0x0000);
    digitalWrite(_cs[index], HIGH);

    return !(v & 0x0004);
}

int MAX6675_Array::readCelsius(uint8_t index) {
    digitalWrite(_cs[index], LOW);
    delayMicroseconds(5);
    uint16_t v = SPI.transfer16(0x0000);
    digitalWrite(_cs[index], HIGH);

    if (v & 0x0004) {
        return -1000;
    }

    return (v >> 3) / 4;
}
