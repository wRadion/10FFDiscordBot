const { SlashCommandBuilder } = require('discord.js');

// Slash command definitions, registered on the guild when the bot starts.
module.exports = [
  new SlashCommandBuilder()
    .setName('roles')
    .setDescription('Update your roles using your 10FastFingers profile')
    .addStringOption(option => option
      .setName('profile')
      .setDescription('Your 10FF profile URL (e.g. https://10fastfingers.com/user/wradion/)')
      .setRequired(true))
    .addStringOption(option => option
      .setName('language')
      .setDescription('Language used for your WPM roles (default: the one you did the most tests in)')
      .setAutocomplete(true))
    .addIntegerOption(option => option
      .setName('wpm')
      .setDescription('Requested normal WPM role, if lower than your max (e.g. 150)')
      .setMinValue(0)
      .setMaxValue(249))
    .addIntegerOption(option => option
      .setName('wpm_advanced')
      .setDescription('Requested advanced WPM role, if lower than your max (e.g. 130)')
      .setMinValue(0)
      .setMaxValue(219))
    .addStringOption(option => option
      .setName('competition')
      .setDescription('10FF competition URL (not supported yet)')),

  new SlashCommandBuilder()
    .setName('rolesclear')
    .setDescription('Remove all your WPM and Verified roles'),
].map(command => command.toJSON());
