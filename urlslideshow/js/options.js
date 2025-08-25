document.addEventListener('DOMContentLoaded', function() {
    const urls = document.querySelector('#urls');
    const add = document.querySelector('#add');
    const save = document.querySelector('#save');
    const defaultTime = document.querySelector('#defaultTime');
    const autostart = document.querySelector('#autostart');
    const fullscreen = document.querySelector('#fullscreen');
    const template = document.querySelector('#url');

    function buildSlides(nodes) {
        return nodes.map(function(node) {
            const urlInput = node.querySelector('input[type=text]');
            const sleepInput = node.querySelector('input[type=number]');
            const sleepValue = parseInt(sleepInput.value);
            return {
                url: urlInput.value.trim(),
                sleep: Number.isFinite(sleepValue) && sleepValue >= 0 ? sleepValue : 0
            };
        }).filter(function(slide) {
            return slide.url && slide.url.startsWith('http');
        });
    }

    function loadSlides() {
        chrome.runtime.sendMessage({ type: 'getSlides' }, function(response) {
            urls.innerHTML = '';
            response.slides.forEach(function(slide) {
                const node = template.content.cloneNode(true);
                node.querySelector('input[type=text]').value = slide.url;
                node.querySelector('input[type=number]').value = Number.isFinite(slide.sleep) ? slide.sleep : 0;
                node.querySelector('input[type=button]').addEventListener('click', function() {
                    this.parentNode.remove();
                });
                urls.appendChild(node);
            });
            defaultTime.value = response.defaultSleep || 60;
            autostart.checked = response.autostart;
            fullscreen.checked = response.fullscreen;
        });
    }

    add.addEventListener('click', function() {
        const node = template.content.cloneNode(true);
        node.querySelector('input[type=text]').value = '';
        node.querySelector('input[type=number]').value = defaultTime.value || 0;
        node.querySelector('input[type=button]').addEventListener('click', function() {
            this.parentNode.remove();
        });
        urls.appendChild(node);
    });

    save.addEventListener('click', function() {
        const slides = buildSlides(Array.from(urls.querySelectorAll('[template=url]')));
        const defaultSleep = parseInt(defaultTime.value) || 60;
        chrome.runtime.sendMessage({
            type: 'putSlides',
            slides: slides,
            defaultSleep: defaultSleep,
            autostart: autostart.checked,
            fullscreen: fullscreen.checked
        }, function(response) {
            if (response && response.success) {
                console.log('Slides saved successfully:', slides);
                alert('Parameters saved');
            } else {
                console.error('Failed to save slides:', response);
            }
        });
    });

    loadSlides();
});