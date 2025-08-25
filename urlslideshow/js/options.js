window.onload = async function() {
    const URLTemplate = new Template(document.querySelector("[template=url]"));
    const nodes = [];

    // Get settings from storage
    const settings = await chrome.storage.local.get(['slides', 'defaultSleep', 'autostart', 'fullscreen']);
    console.log("got", settings);

    document.getElementById("defaultTime").value = settings.defaultSleep || 60;
    document.getElementById("autostart").checked = settings.autostart || false;
    document.getElementById("fullscreen").checked = settings.fullscreen || false;

    (settings.slides || []).forEach(function(slide) {
        const clone = URLTemplate.clone(slide).append();
        clone.find("input[type=button]").onclick = function() {
            chrome.runtime.sendMessage({
                type: "goto",
                url: clone.find("input[type=text]").value
            });
        };
        nodes.push(clone);
    });

    // Add URL line
    document.getElementById("add").onclick = function() {
        const clone = URLTemplate.clone({ url: "", sleep: "" }).append();
        clone.find("input[type=button]").onclick = function() {
            chrome.runtime.sendMessage({
                type: "goto",
                url: clone.find("input[type=text]").value
            });
        };
        nodes.push(clone);
    };

    // Save button
    document.getElementById("save").onclick = async function() {
        const slides = buildSlides(nodes);
        await chrome.runtime.sendMessage({
            type: "putSlides",
            slides: slides,
            defaultSleep: parseInt(document.getElementById("defaultTime").value) || 60,
            autostart: document.getElementById("autostart").checked,
            fullscreen: document.getElementById("fullscreen").checked
        });
        window.close();
    };

    // Build slides array from input elements
    function buildSlides(nodes) {
        return nodes.map(function(node) {
            return {
                url: node.node.querySelector('input[type=text]').value,
                sleep: parseInt(node.node.querySelector('input[type=number]').value) || 0
            };
        }).filter(function(slide) {
            return !!slide.url;
        });
    }
};