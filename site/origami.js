// Step 4 of the cup. See course/depth-scenes.js and course/paper.js in
// tzekid/origami. Only the free vertex of the front flap moves.
(() => {
    const slider = document.querySelector('.fold-control input');
    const views = [...document.querySelectorAll('.cup-angles svg')].map((svg, i) => {
        const yaw = i === 0 ? .38 : 1.14;
        return {
            flap: svg.querySelector('.front-flap'),
            tip: svg.querySelector('.front-tip'),
            sin: Math.sin(yaw), cos: Math.cos(yaw),
        };
    });
    const tilt = .32;
    const radius = 185 * (Math.SQRT2 - 1);
    function fold() {
        const angle = slider.valueAsNumber * Math.PI / 180;
        const c = Math.cos(angle), s = Math.sin(angle);
        const y = 198 - (185 - radius + radius * c) * Math.cos(tilt);
        for (const {flap, tip, sin, cos} of views) {
            const x = 168 + radius * s * sin;
            const screenY = y - radius * s * cos * Math.sin(tilt);
            const point = flap.points.getItem(1);
            point.x = tip.cx.baseVal.value = x;
            point.y = tip.cy.baseVal.value = screenY;
            const front = s * Math.sin(tilt) + c * Math.cos(tilt) * cos > 0;
            flap.setAttribute('fill', front ? '#4e9c92' : '#e3eddb');
        }
        slider.setAttribute('aria-valuetext', slider.value + ' degrees down');
    }
    slider.addEventListener('input', fold);
    fold();
    slider.parentElement.hidden = false;
})();
