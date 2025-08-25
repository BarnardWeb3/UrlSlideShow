var icons = {
    stopped: {
        "24": "icons/slideshow-24.png",
        "32": "icons/slideshow-32.png"
    },
    running: {
        "24": "icons/slideshow-running-24.png",
        "32": "icons/slideshow-running-32.png"
    }
};

// SlideShow class (merged from SlideShow.js)
function SlideShow(options) {
    var noFunc = function() {};
    this.slides = options.slides || [];
    this.defaultSleep = options.defaultSleep || 60;
    this.autostart = options.autostart || false;
    this.fullscreen = options.fullscreen || false;
    this.onstart = options.onstart || noFunc;
    this.onstop = options.onstop || noFunc;
    this.onSlideAdded = options.onSlideAdded || noFunc;
    this.onSlideRemoved = options.onSlideRemoved || noFunc;
}

SlideShow.prototype.setSlides = function(slides) {
    var that = this;
    this.slides.forEach(function(slide) { that.onSlideRemoved(slide, slide._meta); });
    this.slides = slides;
    this.slides.forEach(function(slide) { slide._meta = that.onSlideAdded(slide); });
};

SlideShow.prototype.getSlides = function() {
    return this.slides.map(function(slide) { return { url: slide.url, sleep: slide.sleep }; });
};

SlideShow.prototype.addSlide = function(slide) {
    this.slides.push(slide);
    slide._meta = this.onSlideAdded(slide);
};

SlideShow.prototype.findSlideByUrl = function(url) {
    return this.slides.find(function(slide) { return slide.url == url; });
};

SlideShow.prototype.removeSlideByUrl = function(url) {
    var slide = this.findSlideByUrl(url),
        i = this.slides.indexOf(slide);
    if (i >= 0) {
        this.slides.splice(i, 1);
        this.onSlideRemoved(slide, slide._meta);
    }
    return slide;
};

SlideShow.prototype.startStop = function() {
    if (!this.running) this.start();
    else this.stop();
};

SlideShow.prototype.start = function() {
    if (this.running) return;
    console.warn(this, "start()");
    this.running = true;
    this.nextSlidePlease(true);
    this.onstart && this.onstart(this);
};

SlideShow.prototype.stop = function() {
    this._scheduledHandle = this._scheduledHandle && clearTimeout(this._scheduledHandle) && undefined;
    if (!this.running) return;
    this.running = false;
    console.log("Stopping...");
    this._tabPromise && this._tabPromise.then(function(tab) {
        chrome.tabs.remove(tab.id, function() {
            var e = chrome.runtime.lastError;
        });
    });
    this._tabPromise = undefined;
    this.onstop && this.onstop(this);
};

SlideShow.prototype.nextSlidePlease = function(rotate) {
    var that = this;
    var slide = this.slides[++this.index] || this.slides[this.index=0];

    this._tabPromise = this._tabPromise || new Promise(function(resolve, reject) {
        chrome.tabs.create({ active: true }, function(tab) {
            if (that.fullscreen) {
                chrome.windows.update(tab.windowId, { state: "fullscreen" });
            }
            resolve(tab);
        });
    });

    this._tabPromise.then(function(tab) {
        console.log('Showing slide', slide);
        chrome.tabs.update(tab.id, { url: slide.url }, function(tab) {
            if (chrome.runtime.lastError) {
                console.error("Tab update failed: " + chrome.runtime.lastError.message);
                that.stop();
            }
        });
    });

    rotate && this._tabPromise.then(function() {
        var sleep = slide.sleep || that.defaultSleep;
        that._scheduledHandle = setTimeout(that.nextSlidePlease.bind(that, rotate), sleep * 1000);
    }, function fail() {
        that.stop();
    });
};

SlideShow.prototype.goto = function(index) {
    if (this.running) {
        this._scheduledHandle = this._scheduledHandle && clearTimeout(this._scheduledHandle) && undefined;
        this.index = index - 1;
        this.nextSlidePlease(true);
    }
};

SlideShow.prototype.gotoSlideByUrl = function(url) {
    var slide = this.findSlideByUrl(url);
    this.goto(this.slides.indexOf(slide));
};

// Initialize SlideShow
let show = null;

async function loadShow() {
    const data = await chrome.storage.local.get(['slides', 'defaultSleep', 'autostart', 'fullscreen']);
    show = new SlideShow({
        slides: data.slides || [],
        defaultSleep: parseInt(data.defaultSleep) || 60,
        autostart: !!data.autostart,
        fullscreen: !!data.fullscreen,
        onstart: function() {
            chrome.action.setIcon({ path: icons.running });
            chrome.contextMenus.update(startStopMenuItem, { title: "Stop slideshow" });
        },
        onstop: function() {
            chrome.action.setIcon({ path: icons.stopped });
            chrome.contextMenus.update(startStopMenuItem, { title: "Start slideshow" });
        },
        onSlideAdded: function(slide) {
            console.log("new slide", slide);
            return chrome.contextMenus.create({
                type: "normal",
                title: slide.url,
                parentId: "slidesId",
                contexts: ["action"],
                onclick: function() {
                    show.gotoSlideByUrl(slide.url);
                }
            });
        },
        onSlideRemoved: function(slide, data) {
            chrome.contextMenus.remove(data);
            console.log("slide removed", slide);
        }
    });
}

async function saveShow(show) {
    console.info("saveShow()", show);
    await chrome.storage.local.set({
        slides: show.getSlides(),
        defaultSleep: show.defaultSleep,
        autostart: show.autostart || false,
        fullscreen: show.fullscreen || false
    });
}

// Initialize context menus
let startStopMenuItem, addUrlMenuItem, removeUrlMenuItem;

function initContextMenus() {
    startStopMenuItem = chrome.contextMenus.create({
        type: "normal",
        title: "Start Slideshow",
        contexts: ["action"],
        onclick: function() {
            show.startStop();
        }
    });

    addUrlMenuItem = chrome.contextMenus.create({
        type: "normal",
        title: "Add this page",
        contexts: ["action"],
        onclick: async function() {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab && tab.url) {
                show.addSlide({ url: tab.url });
                await saveShow(show);
                updateActiveUrl(tab.url);
            }
        }
    });

    removeUrlMenuItem = chrome.contextMenus.create({
        type: "normal",
        title: "Remove this page",
        contexts: ["action"],
        onclick: async function() {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab && tab.url) {
                show.removeSlideByUrl(tab.url);
                await saveShow(show);
                updateActiveUrl(tab.url);
            }
        }
    });

    chrome.contextMenus.create({
        type: "normal",
        title: "Goto Slides",
        id: "slidesId",
        contexts: ["action"]
    });
}

// Action click handler
chrome.action.onClicked.addListener(function() {
    show.startStop();
});

// Message listener
chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
    switch (message.type) {
        case "goto":
            if (show) {
                var url = message.url;
                for (var i = 0; i < show.slides.length; i++) {
                    if (show.slides[i].url == url) {
                        show.goto(i);
                        break;
                    }
                }
            }
            break;
        case "getSlides":
            sendResponse({
                slides: show.getSlides(),
                defaultSleep: show.defaultSleep,
                autostart: show.autostart,
                fullscreen: show.fullscreen
            });
            break;
        case "putSlides":
            show.setSlides(message.slides);
            show.defaultSleep = message.defaultSleep || 60;
            show.autostart = message.autostart;
            show.fullscreen = message.fullscreen;
            saveShow(show);
            break;
    }
});

// Active tab tracking
let activeTabId, activeUrl;

function updateActiveUrl(url) {
    activeUrl = url;
    var inRotation = show.findSlideByUrl(activeUrl);
    chrome.contextMenus.update(addUrlMenuItem, { enabled: !inRotation });
    chrome.contextMenus.update(removeUrlMenuItem, { enabled: !!inRotation });
}

chrome.tabs.onActivated.addListener(async function(activeInfo) {
    activeTabId = activeInfo.tabId;
    activeUrl = null;
    const tab = await chrome.tabs.get(activeTabId);
    if (activeUrl == null) {
        updateActiveUrl(tab.url);
    }
});

chrome.tabs.onUpdated.addListener(function(tabId, changeInfo, tab) {
    if (tabId == activeTabId) {
        updateActiveUrl(tab.url);
    }
});

// Initialize
(async () => {
    await loadShow();
    initContextMenus();
    if (show.autostart) show.startStop();
})();