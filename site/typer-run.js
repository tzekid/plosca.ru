// Read the same ten-word record available for download below the player.
// TYR1 v2 stores a setup, the target words and 16 bytes per input event.
(() => {
    const player = document.querySelector(".run-player");
    const link = document.querySelector("a[data-record]");
    const play = player.querySelector("button");
    const slider = player.querySelector("input");
    const clock = player.querySelector(".run-clock");
    const [typed, error, remaining] = player.querySelector(".run-text").children;

    function readRecord(bytes) {
        const view = new DataView(bytes);
        const decoder = new TextDecoder();
        const text = (offset, size) => decoder.decode(new Uint8Array(bytes, offset, size));
        const number = offset => view.getUint32(offset, true);
        if (text(0, 4) !== "TYR1" || number(4) !== 2) throw Error("Unknown recording format");

        let offset = 28 + number(24); // skip the setup and language name
        const wordCount = number(offset);
        const words = [];
        offset += 4;
        for (let i = 0; i < wordCount; i++) {
            const size = number(offset);
            words.push(text(offset + 8, size));
            offset += 8 + size;
        }
        const target = words.join(" ");
        const count = number(offset);
        offset += 4;
        const start = view.getFloat64(offset, true);
        const frames = [{ ms: 0, input: "", key: "Start" }];
        let input = "";
        for (let i = 0; i < count; i++, offset += 16) {
            const kind = view.getUint8(offset + 8);
            if (kind !== 3 && kind !== 4) continue; // Only insert and delete change this example.
            const key = kind === 3 ? String.fromCodePoint(number(offset + 12)) : "Backspace";
            input = kind === 3 ? input + key : input.slice(0, -1);
            const ms = view.getFloat64(offset, true) - start;
            frames.push({ ms, input, key: key === " " ? "Space" : key });
        }
        if (input !== target) throw Error("Incomplete recording");
        return { frames, target };
    }

    function mount({ frames, target }) {
        let timer;
        const end = frames.length - 1;
        slider.max = String(end);
        const mistake = frames.findIndex(frame => !target.startsWith(frame.input));
        slider.parentElement.style.setProperty("--mistake", String(mistake / end));
        function pause() {
            clearTimeout(timer);
            timer = undefined;
            play.textContent = slider.valueAsNumber === end ? "Replay" : "Play";
        }
        function show(index) {
            const { input, key, ms } = frames[index];
            const seconds = (ms / 1000).toFixed(2);
            const correct = target.startsWith(input);
            typed.textContent = correct ? input : input.slice(0, -1);
            error.textContent = correct ? "" : input.at(-1);
            remaining.textContent = target.slice(input.length);
            slider.value = String(index);
            slider.setAttribute("aria-valuetext", key + (correct ? "" : ", incorrect") + ", " + seconds + " seconds");
            clock.textContent = seconds + " s";
        }
        function advance(start) {
            const index = slider.valueAsNumber;
            if (index === end) return pause();
            timer = setTimeout(() => {
                show(index + 1);
                advance(start);
            }, Math.max(0, start + frames[index + 1].ms - performance.now()));
        }
        play.addEventListener("click", () => {
            if (timer !== undefined) return pause();
            if (slider.valueAsNumber === end) show(0);
            play.textContent = "Pause";
            advance(performance.now() - frames[slider.valueAsNumber].ms);
        });
        slider.addEventListener("input", () => {
            pause();
            show(slider.valueAsNumber);
        });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) pause();
        });
        show(0);
        player.hidden = false;
    }

    fetch(link.href).then(response => response.arrayBuffer()).then(readRecord).then(mount)
        .catch(() => { player.hidden = true; });
})();
