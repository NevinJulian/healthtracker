import React from 'react';
import { createDrawerNavigator } from '@react-navigation/drawer';
import { View, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DrawerActions, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import DashboardScreen from '../screens/DashboardScreen';
import OverviewScreen from '../screens/OverviewScreen';
import AnalyticsDashboardScreen from '../screens/AnalyticsDashboardScreen';
import WeeklyReviewScreen from '../screens/WeeklyReviewScreen';
import GymCalendarScreen from '../screens/GymCalendarScreen';
import MealPrepScreen from '../screens/MealPrepScreen';
import TemplateEditorScreen from '../screens/TemplateEditorScreen';
import RecipesScreen from '../screens/RecipesScreen';
import RecipeDetailScreen from '../screens/RecipeDetailScreen';
import RecipeEditorScreen from '../screens/RecipeEditorScreen';
import DiscoverScreen from '../screens/DiscoverScreen';
import DiscoverDetailScreen from '../screens/DiscoverDetailScreen';
import ShoppingListScreen from '../screens/ShoppingListScreen';
import CookingTasksScreen from '../screens/CookingTasksScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { Typography, Spacing, Radius } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import { createStackNavigator } from '@react-navigation/stack';

const Drawer = createDrawerNavigator();
const RecipeStack = createStackNavigator();
const DiscoverStack = createStackNavigator();

function RecipesStackScreen() {
  return (
    <RecipeStack.Navigator screenOptions={{ headerShown: false }}>
      <RecipeStack.Screen name="RecipesMain" component={RecipesScreen} />
      <RecipeStack.Screen name="RecipeDetail" component={RecipeDetailScreen} />
      <RecipeStack.Screen name="RecipeEditor" component={RecipeEditorScreen} />
    </RecipeStack.Navigator>
  );
}

function DiscoverStackScreen() {
  return (
    <DiscoverStack.Navigator screenOptions={{ headerShown: false }}>
      <DiscoverStack.Screen name="DiscoverMain" component={DiscoverScreen} />
      <DiscoverStack.Screen name="DiscoverDetail" component={DiscoverDetailScreen} />
    </DiscoverStack.Navigator>
  );
}

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

const DRAWER_ICONS: Record<string, IoniconsName> = {
  Today: 'barbell-outline',
  Schedule: 'calendar-outline',
  Analytics: 'stats-chart-outline',
  'Weekly review': 'calendar-number-outline',
  'Gym calendar': 'fitness-outline',
  'Meal Prep': 'nutrition-outline',
  Template: 'create-outline',
  Recipes: 'restaurant-outline',
  Discover: 'compass-outline',
  Shopping: 'cart-outline',
  'Cooking Tasks': 'flame-outline',
  Settings: 'settings-outline',
};

function DrawerIcon({ label, focused }: { label: string; focused?: boolean }) {
  const iconName: IoniconsName = DRAWER_ICONS[label] ?? 'ellipse-outline';
  const { colors } = useTheme();
  const styles = useStyles();
  const color = focused ? colors.sageDeep : colors.textSecondary;
  return (
    <View style={styles.iconContainer}>
      <Ionicons name={iconName} size={20} color={color} />
    </View>
  );
}

/** Hamburger button rendered on the RIGHT side of every header. */
function HeaderRightMenu() {
  const navigation = useNavigation();
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={styles.burgerBtn}
      onPress={() => navigation.dispatch(DrawerActions.toggleDrawer())}
      activeOpacity={0.7}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityLabel="Open navigation menu"
      accessibilityRole="button"
    >
      <View style={styles.burgerLine} />
      <View style={styles.burgerLine} />
      <View style={styles.burgerLine} />
    </TouchableOpacity>
  );
}

// Separate from AppNavigator, which the drawer tests call as a plain function.
function ThemedDrawer({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Drawer.Navigator
      screenOptions={({ route }) => ({
        // ── Header ──────────────────────────────────────────────
        headerShown: true,
        headerStyle: {
          backgroundColor: colors.surface,
          // Hairline bottom border — depth via tone, not hard lines
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        } as any,
        headerTintColor: colors.textPrimary,
        headerTitleStyle: {
          fontFamily: Typography.display,
          fontSize: Typography.sizes.xl,
        },
        // Move burger to the RIGHT, suppress default left icon
        headerLeft: () => null,
        headerRight: () => <HeaderRightMenu />,
        // ── Drawer ──────────────────────────────────────────────
        drawerPosition: 'right',
        drawerStyle: {
          backgroundColor: colors.background,
          width: 280,
        },
        // Active item: sage-deep text on sage tint background
        drawerActiveTintColor: colors.sageDeep,
        drawerInactiveTintColor: colors.textSecondary,
        drawerActiveBackgroundColor: colors.sageTint,
        // Label: Plus Jakarta Sans 600, medium size
        drawerLabelStyle: styles.drawerLabel,
        // Rounded active item background per Verdure shape language
        drawerItemStyle: styles.drawerItem,
        drawerIcon: ({ focused }: { focused: boolean }) => (
          <DrawerIcon label={route.name} focused={focused} />
        ),
      })}
    >
      {children}
    </Drawer.Navigator>
  );
}

export default function AppNavigator() {
  return (
    <ThemedDrawer>
      <Drawer.Screen name="Today" component={DashboardScreen} />
      <Drawer.Screen name="Schedule" component={OverviewScreen} />
      <Drawer.Screen name="Analytics" component={AnalyticsDashboardScreen} />
      <Drawer.Screen name="Weekly review" component={WeeklyReviewScreen} />
      <Drawer.Screen name="Gym calendar" component={GymCalendarScreen} />
      <Drawer.Screen name="Meal Prep" component={MealPrepScreen} />
      <Drawer.Screen name="Recipes" component={RecipesStackScreen} />
      <Drawer.Screen name="Discover" component={DiscoverStackScreen} />
      <Drawer.Screen name="Shopping" component={ShoppingListScreen} />
      <Drawer.Screen name="Cooking Tasks" component={CookingTasksScreen} />
      <Drawer.Screen name="Template" component={TemplateEditorScreen} />
      <Drawer.Screen name="Settings" component={SettingsScreen} />
    </ThemedDrawer>
  );
}

const useStyles = makeStyles((colors) => ({
  // Drawer label — Plus Jakarta Sans 600 SemiBold, breathing room after the icon
  drawerLabel: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    marginLeft: Spacing.sm,
  },
  // Rounded item background — Verdure shape language (cards/rows are soft + rounded)
  drawerItem: {
    borderRadius: Radius.md,
    marginHorizontal: Spacing.sm,
    marginVertical: 2,
  },
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 28,
  },

  // Right-side hamburger — token color, no raw hex
  burgerBtn: {
    marginRight: Spacing.lg,
    gap: 5,
    paddingVertical: 4,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  burgerLine: {
    height: 2,
    width: 22,
    borderRadius: Radius.sm / 5,
    backgroundColor: colors.textPrimary,
  },
}));
