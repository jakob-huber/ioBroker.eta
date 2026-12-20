![Logo](admin/eta.png)
# ioBroker.eta

Reads every datapoint of an ETA heating system through the ETAtouch REST API and writes values the boiler marks as writable.

The adapter expects LAN access to be enabled on the ETAtouch display. The default address is `10.10.1.80`, port `8080`.

## Installation

Install the adapter in ioBroker from this repository URL:

```text
https://github.com/jakob-huber/ioBroker.eta
```

Then create an instance and set the boiler address, port, and poll interval.

## Datapoints

Each unique menu variable becomes one state under `eta.0`. The state id is the ETA address with underscores, for example `eta.0.264_10241_0_11127_0` for the outdoor sensor. Numeric values are scaled. Text and option values use the boiler label. `xxx` and `---` are stored as empty values.

Current faults are stored in `eta.0.errors.count` and `eta.0.errors.text`.

Writes are accepted only after the adapter has read the variable info and the boiler reports the variable as writable. The adapter converts the written value back to the raw boiler unit.

## Changelog

### 0.0.1

- Initial release
