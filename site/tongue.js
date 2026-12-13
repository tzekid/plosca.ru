// The audio links remain ordinary, playable files without this enhancement.
(() => {
    const scene = document.querySelector('.intercom');
    const audio = scene.querySelector('audio');
    let current;

    function stop() {
        audio.pause();
        current?.setAttribute('aria-pressed', 'false');
        current = null;
    }
    audio.addEventListener('ended', stop);
    scene.addEventListener('change', stop);
    window.addEventListener('pagehide', stop);
    for (const link of scene.querySelectorAll('.line-audio')) {
        link.setAttribute('role', 'button');
        link.setAttribute('aria-pressed', 'false');
        link.addEventListener('keydown', event => {
            if (event.key !== ' ') return;
            event.preventDefault();
            if (!event.repeat) link.click();
        });
        link.addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            const wasPlaying = current === link;
            stop();
            if (wasPlaying) return;
            current = link;
            link.classList.remove('unavailable');
            link.setAttribute('aria-pressed', 'true');
            audio.src = link.href;
            audio.play().catch(error => {
                if (error.name === 'AbortError' || current !== link) return;
                stop();
                link.classList.add('unavailable');
            });
        });
    }
})();
