var mongoose = require('mongoose');
var Schema = mongoose.Schema;

var endpointSchema = new Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User', 
        required: true,
        index: true
    },

    url: {
        type: String,
        required: true,
        trim: true 
    },

    active: {
        type: Boolean,
        default: true
    },

    maxRps: {
        type: Number,
        default: 5, 
        min: [1, 'maxRps must be at least 1'],
        validate: {
            validator: Number.isInteger,
            message: '{VALUE} is not a valid integer for maxRps'
        }
    }
}, {
    timestamps: true, 
    background: true
});

module.exports = mongoose.model('Endpoint', endpointSchema);