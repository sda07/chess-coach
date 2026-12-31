# Chess Coach

En Croissant with one extra page. The coach fetches your finished rapid and blitz games from chess.com, and Stockfish checks every move. You get accuracy scores, the key moments of each game, and a plain-English reason for each mistake. The Progress tab shows your accuracy by phase, time control and opening. Winning positions you let slip become lessons: from just before the mistake you play four moves against Stockfish, with hints, one retry and the reason for each wrong move. You can then play the game out.

The explanations are written by the app from the board and Stockfish’s lines. They work offline and use no AI service.

- **Install:** open the latest green run of [Windows installer](https://github.com/sda07/chess-coach/actions/workflows/windows.yml), sign in to GitHub, and download `chess-coach-windows`. Windows warns about an unknown publisher because the app is unsigned.
- **Your data:** games and progress stay on your PC, in `%APPDATA%\io.github.sda07.chesscoach`.
- **Beside En Croissant:** the coach has its own name and folders, so both can be installed. It has no automatic updates and no usage tracking.
- **Code:** the coach lives in `src/components/coach`.

Based on [En Croissant](https://github.com/franciscoBSalgueiro/en-croissant) by Francisco Salgueiro, under the same GPL-3.0 licence. Its original README follows.

---

<br />
<div align="center">
  <a href="https://github.com/franciscoBSalgueiro/en-croissant">
    <img width="115" height="115" src="https://github.com/franciscoBSalgueiro/en-croissant/blob/master/src-tauri/icons/icon.png" alt="Logo">
  </a>

<h3 align="center">En Croissant</h3>

  <p align="center">
    The Ultimate Chess Toolkit
    <br />
    <a href="https://www.encroissant.org"><strong>encroissant.org</strong></a>
    <br />
    <br />
    <a href="https://discord.gg/tdYzfDbSSW">Discord Server</a>
    ·
    <a href="https://www.encroissant.org/download">Download</a>
    .
    <a href="https://www.encroissant.org/docs">Explore the docs</a>
  </p>
</div>

En-Croissant is an open-source, cross-platform chess GUI that aims to be powerful, customizable and easy to use.

## Features

- Store and analyze your games from [lichess.org](https://lichess.org) and [chess.com](https://chess.com)
- Multi-engine analysis. Supports all UCI engines
- Prepare a repertoire and train it with spaced repetition
- Simple engine and database installation and management
- Create, manage and search databases containing millions of games with advanced filtering and fast position search

![Stockfish, Leela Chess Zero, and Komodo analyzing the same position in En Croissant](https://raw.githubusercontent.com/franciscoBSalgueiro/encroisssant-site/master/public/showcase.webp)

## Building from source

Refer to the [Tauri documentation](https://tauri.app/start/prerequisites/) for the requirements on your platform.

En-Croissant uses pnpm as the package manager for dependencies. Refer to the [pnpm install instructions](https://pnpm.io/installation) for how to install it on your platform.

```bash
git clone https://github.com/franciscoBSalgueiro/en-croissant
cd en-croissant
pnpm install
pnpm build
```

The built app can be found at `src-tauri/target/release`

## Donate

If you wish to support the development of this GUI, you can do so [here](https://encroissant.org/support). All donations are greatly appreciated!

## Contributing

For contributing to this project please refer to the [Contributing guide](./CONTRIBUTING.md).

## License

This software is licensed under GPL-3.0 License.
Some bundled chess piece sets are distributed under separate licenses.
