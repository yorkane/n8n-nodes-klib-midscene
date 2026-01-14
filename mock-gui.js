module.exports = {
    // Mock minimal interface if needed, or just empty object
    MessageLoop: {
        run: () => {},
        quit: () => {}
    },
    Window: class {},
    // Add other mocks if runtime errors occur
};
