# tree-sitter-sed

[![CI](https://github.com/konomanoasa/tree-sitter-sed/actions/workflows/ci.yaml/badge.svg)](https://github.com/konomanoasa/tree-sitter-sed/actions/workflows/ci.yaml)
[![crates.io](https://img.shields.io/crates/v/tree-sitter-sed?color=ea7233)](https://crates.io/crates/tree-sitter-sed)
[![npm](https://img.shields.io/npm/v/tree-sitter-sed?color=ea7233)](https://www.npmjs.com/package/tree-sitter-sed)
[![pkg.go.dev](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fpkg.go.dev%2Fv1%2Fmodule%2Fgithub.com%2Fkonomanoasa%2Ftree-sitter-sed&query=%24.version&label=pkg.go.dev&color=ea7233)](https://pkg.go.dev/github.com/konomanoasa/tree-sitter-sed/bindings/go)
[![PyPI](https://img.shields.io/pypi/v/tree-sitter-sed?color=ea7233)](https://pypi.org/project/tree-sitter-sed/)
[![Swift Package Index](https://img.shields.io/github/v/tag/konomanoasa/tree-sitter-sed?sort=semver&label=swift%20package%20index&color=ea7233)](https://swiftpackageindex.com/konomanoasa/tree-sitter-sed)

[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) grammars for
GNU sed 4.10.

## Installation

```sh
npm install tree-sitter-sed
```

## Grammars

| Grammar ID | Dialect |
| ---------- | ------- |
| `sed`      | GNU BRE |
| `sed_ere`  | GNU ERE |

## Development

```sh
npm ci
npm test
```

## Specifications

- [GNU sed Manual 4.10](https://www.gnu.org/software/sed/manual/sed.html)
- [GNU sed 4.10 regular expressions](https://www.gnu.org/software/sed/manual/sed.html#sed-regular-expressions)

## License

[MIT](LICENSE)
