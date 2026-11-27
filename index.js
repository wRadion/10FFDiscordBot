require('dotenv').config();

const {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
} = require('discord.js');
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    // Needed to delete messages of muted users (no message content required)
    GatewayIntentBits.GuildMessages,
    // Admin commands sent by DM (bots still receive the content of DMs without the Message Content intent)
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel],
});
const RequestQueue = require('./src/request_queue');
const COMMANDS = require('./src/commands');
// const LeaderboardWatcher = require('./src/leaderboard_watcher');
//const CompCreator = require('./src/comp_creator');

const config = require('./data/config.json');
const LANGUAGES = require('./data/languages.json');
const COLORS = require('./data/colors.json');
const ROLES = require('./data/roles.json');

const PROFILE_URL_REGEX = /^https:\/\/10fastfingers\.com\/([a-z-]{2,5}\/)?user\/.+\/?$/;
const COMPETITION_URL_REGEX = /^https:\/\/10fastfingers\.com\/competition\/[a-f0-9]+\/?$/;
const HELP_URL = 'https://github.com/wRadion/10FFDiscordBot';

let server;
let queue;
let autoRolesChannel;
let leaderboardWatcher;

let mutedUsers = [];

client.once(Events.ClientReady, async () => {
  try {
    console.log(`Logged in as ${client.user.tag}!`);

  // Fetch Guild
  server = await client.guilds.fetch(config.guildId);

  // Fetch #auto-roles Channel
  autoRolesChannel = await server.channels.fetch(config.channels.autoRoles);
  if (!autoRolesChannel?.isTextBased()) {
    throw new Error(`Configured auto-roles channel ${config.channels.autoRoles} is not text-based`);
  }

  // Register slash commands on the guild (guild commands are updated instantly)
  try {
    await server.commands.set(COMMANDS);
    console.log(`Registered slash commands: ${COMMANDS.map(c => `/${c.name}`).join(', ')}`);
  } catch (error) {
    console.error('Could not register slash commands. Make sure the bot was invited with the `applications.commands` scope.', error);
  }

  // Initialize RequestQueue
  queue = new RequestQueue(server);

  // Schedule leaderboard watching
  // leaderboardWatcher = new LeaderboardWatcher(server, config.users, config.channels.topsUpdates);

  if (process.env.NODE_ENV === "production") {
    // schedule.scheduleJob('0 0 * * *', function() { leaderboardWatcher.start(0, 28) });
    // schedule.scheduleJob('2 0 * * *', function() { leaderboardWatcher.start(28, 57) });
    // schedule.scheduleJob('0 12 * * *',function() { leaderboardWatcher.start(0, 28) });
    // schedule.scheduleJob('2 12 * * *',function() { leaderboardWatcher.start(28, 57) });
    // schedule.scheduleJob('0 0 1 * *', function() { leaderboardWatcher.detectAccountsChange(0, 28, true) });
    // schedule.scheduleJob('2 0 1 * *', function() { leaderboardWatcher.detectAccountsChange(28, 57, true) });
    // schedule.scheduleJob('0 0 8 * *', function() { leaderboardWatcher.detectAccountsChange(0, 28) });
    // schedule.scheduleJob('2 0 8 * *', function() { leaderboardWatcher.detectAccountsChange(28, 57) });
    // schedule.scheduleJob('0 0 15 * *',function() { leaderboardWatcher.detectAccountsChange(0, 28) });
    // schedule.scheduleJob('2 0 15 * *',function() { leaderboardWatcher.detectAccountsChange(28, 57) });
    // schedule.scheduleJob('0 0 22 * *',function() { leaderboardWatcher.detectAccountsChange(0, 28) });
    // schedule.scheduleJob('2 0 22 * *',function() { leaderboardWatcher.detectAccountsChange(28, 57) });
  }

    console.log('Bot is Ready!');
    console.log('NODE_ENV = ' + process.env.NODE_ENV);
  } catch (error) {
    console.error('Discord client initialization failed:', error);
    client.destroy();
    process.exitCode = 1;
  }
});

process.on('SIGINT', () => {
  client.destroy();
  console.log('Terminated gracefully.');
  process.exit();
});

function isAdmin(userId) {
  return [config.users.wradion, ...Object.values(config.moderators)].includes(userId);
}

/*
 * Messages: only used for admin commands sent by DM and to delete messages of muted users.
 */

client.on(Events.MessageCreate, message => {
  void handleMessage(message).catch(error => {
    console.error('Failed to process Discord message:', error);
  });
});

async function handleMessage(message) {
  let user = message.author;

  // If it's this bot, just skip
  if (user.id === client.user.id) return;

  if (mutedUsers.includes(user.id) && message.channel.type !== ChannelType.DM) {
    await message.delete();
    return;
  }

  if (message.channel.type !== ChannelType.DM || !isAdmin(user.id)) return;

  if (message.content === 'disable') {
    console.debug('Disabling the bot...');
    await autoRolesChannel.send({
      embeds: [{
        color: COLORS.warning,
        description: '⚠ Bot is now disabled due to maintenance.'
      }]
    });
    await autoRolesChannel.permissionOverwrites.edit(server.roles.everyone, { UseApplicationCommands: false });
    console.debug('Bot disabled.');
  } else if (message.content === 'enable') {
    console.debug('Enabling the bot...');
    await autoRolesChannel.permissionOverwrites.edit(server.roles.everyone, { UseApplicationCommands: null });
    await autoRolesChannel.send({
      embeds: [{
        color: COLORS.success,
        description: ':white_check_mark: Bot is now enabled!'
      }]
    });
    console.debug('Bot enabled!');
  } else if (message.content.startsWith('mute')) {
    const paramId = message.content.split(' ')[1];
    mutedUsers.push(paramId);
  } else if (message.content.startsWith('run 1')) {
    console.log('Starting the leaderboard watcher manually...');
    console.log('First batch');
    await message.reply('Starting the leaderboard, first batch (0, 28)...');
    await leaderboardWatcher.start(0, 28);
    await message.reply('Done');
    console.log('First batch done.');
  } else if (message.content.startsWith('run 2')) {
    console.log('Starting the leaderboard watcher manually...');
    console.log('Second batch');
    await message.reply('Starting the leaderboard, second batch (28, 57)...');
    await leaderboardWatcher.start(28, 57);
    await message.reply('Done');
    console.log('Second batch done.');
  } /*else if (message.content.startsWith('comp')) {
    const args = message.content.split(/\s+/);
    args.shift();
    CompCreator.createComp(args[0]);
  }*/
}

/*
 * Slash commands: /roles and /rolesclear
 */

client.on(Events.InteractionCreate, interaction => {
  void handleInteraction(interaction).catch(async error => {
    console.error('Failed to process Discord interaction:', error);
    if (!interaction.isChatInputCommand()) return;
    const payload = errorPayload('An unexpected error occurred. Please try again later');
    try {
      if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
      else await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    } catch {
      // Nothing more we can do.
    }
  });
});

function errorPayload(error) {
  return {
    embeds: [{
      color: COLORS.error,
      description: `:x: **Error:** ${error}.\n\n` +
        `Please read ${HELP_URL} for more help.`
    }]
  };
}

function formatLanguageName(name) {
  const spaced = name.replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

async function handleInteraction(interaction) {
  if (interaction.isAutocomplete()) {
    if (interaction.commandName !== 'roles') return;
    const focused = interaction.options.getFocused(true);
    if (focused.name !== 'language') return;
    const search = focused.value.toLowerCase().replace(/\s+/g, '_');
    await interaction.respond(
      LANGUAGES
        .filter(l => l !== null && l.name.includes(search))
        .slice(0, 25)
        .map(l => ({ name: formatLanguageName(l.name), value: l.name }))
    );
    return;
  }

  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== 'roles' && interaction.commandName !== 'rolesclear') return;

  const user = interaction.user;

  async function replyError(error) {
    await interaction.reply({ ...errorPayload(error), flags: MessageFlags.Ephemeral });
  }

  if (!server || !queue) {
    await replyError('The bot is starting, please retry in a few seconds');
    return;
  }

  if (interaction.guildId !== config.guildId) {
    await replyError('This command can only be used in the 10FF Discord server');
    return;
  }

  if (process.env.NODE_ENV !== 'production') {
    // In development, only admins can use the commands (in any channel)
    if (!isAdmin(user.id)) {
      await replyError('The bot is currently in development mode');
      return;
    }
  } else if (interaction.channelId !== config.channels.autoRoles) {
    await replyError(`You can only use the \`/${interaction.commandName}\` command inside the ${autoRolesChannel} channel`);
    return;
  }

  // Ignore banned/muted users
  if (Object.values(config.bannedUsers).includes(user.id) || mutedUsers.includes(user.id)) {
    await interaction.reply({
      embeds: [{
        color: COLORS.error,
        description: '🔇 You are not allowed to use this command.'
      }],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const member = await server.members.fetch(user.id);
  const options = interaction.options;

  console.debug(`User ${user.username} issued command \`/${interaction.commandName}\` ${options.data.map(o => `${o.name}:${o.value}`).join(' ')}`);

  if (interaction.commandName === 'rolesclear') {
    try {
      const removedRoles = [];
      for (const role of member.roles.cache.values()) {
        const rid = role.id.toString();
        if (Object.values(ROLES.norm).includes(rid) || Object.values(ROLES.adv).includes(rid) || rid == ROLES.verified || rid == ROLES.verifiedAdv) {
          await member.roles.remove(role.id);
          removedRoles.push(role.name);
        }
      }
      await interaction.editReply({
        embeds: [{
          color: COLORS.success,
          description: removedRoles.length > 0
            ? `:white_check_mark: The following roles were __removed__:\n${removedRoles.map(r => `- **${r}**`).join('\n')}`
            : ':information_source: You have no WPM or Verified roles to remove.'
        }]
      });
    } catch (error) {
      console.error(error);
      await interaction.editReply(errorPayload('Could not remove your roles'));
    }
    return;
  }

  // Command `/roles`
  const url = options.getString('profile', true).trim();
  const language = options.getString('language')?.trim().toLowerCase().replace(/\s+/g, '_');
  const norm = options.getInteger('wpm') ?? undefined;
  const adv = options.getInteger('wpm_advanced') ?? undefined;
  const compUrl = options.getString('competition')?.trim();

  // Params validation (WPM ranges are enforced by Discord)
  let error = null;
  if (!PROFILE_URL_REGEX.test(url)) error = 'Invalid 10FF Profile URL';
  else if (language && !LANGUAGES.find(l => l !== null && l.name === language)) error = `Language \`${language}\` doesn't exist or is not supported`;
  else if (compUrl && !COMPETITION_URL_REGEX.test(compUrl)) error = 'Invalid 10FF Competition URL';

  if (error) {
    await interaction.editReply(errorPayload(error));
    return;
  }

  // Add command to queue
  const position = queue.enqueue({
    interaction: interaction,
    user: user,
    member: member,
    url: url,
    langId: language ? LANGUAGES.findIndex(l => l !== null && l.name === language) : 0, // Get language id
    norm: norm,
    adv: adv,
    compUrl: compUrl
  });

  if (position > 0) {
    await interaction.editReply({
      embeds: [{
        color: COLORS.info,
        description: `:information_source: Your request has been registered. You're in position **#${position}** in the queue.`
      }]
    });
  }
}

client.on(Events.Error, error => {
  console.error('Discord client error:', error);
});

client.login(process.env.DISCORD_BOT_TOKEN).catch(error => {
  console.error('Unable to log in to Discord:', error);
  process.exitCode = 1;
});
